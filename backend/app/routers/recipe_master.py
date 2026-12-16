"""レシピマスタ API（一覧・検索・作成・更新・削除）。"""

from fastapi.responses import Response
from app.services.recipe_images import normalize_photo
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func
from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError

from app.database import get_db
from app.models import RecipePhoto, Recipe, RecipeFavorite, RecipeLike
from app.routers.auth import get_current_user
from app.schemas import RecipeCreate, RecipeResponse, RecipeSearchResponse, RecipeUpdate
from app.services.allergens import ALLERGEN_CATALOG
from app.services.ingredients import list_recipe_ingredient_names
from app.services.ingredient_search import match_score, suggestion_score, keyword_matches

router = APIRouter(prefix="/recipe-master", tags=["recipe-master"])


def _like_counts(db: Session, user_id: str) -> dict[str, int]:
    rows = (
        db.query(RecipeLike.recipe_id, func.count(RecipeLike.id))
        .filter(RecipeLike.user_id == user_id)
        .group_by(RecipeLike.recipe_id)
        .all()
    )
    return {recipe_id: int(count) for recipe_id, count in rows}


def _to_response(recipe: Recipe, counts: dict[str, int], favorites: set[str] | None = None) -> RecipeResponse:
    response = RecipeResponse.model_validate(recipe)
    return response.model_copy(update={"liked_count": counts.get(recipe.id, 0), "is_favorite": recipe.id in (favorites or set())})


def _favorites(db: Session, user_id: str) -> set[str]:
    return {row.recipe_id for row in db.query(RecipeFavorite).filter(RecipeFavorite.user_id == user_id).all()}


def _visible_to_user(user_id: str):
    return Recipe.is_official.is_(True) | Recipe.is_public.is_(True) | (Recipe.owner_id == user_id)


@router.get("/suggestions", response_model=list[str])
def ingredient_suggestions(
    query: str = Query(min_length=1, max_length=100),
    user=Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[str]:
    """入力中の食材候補。あいまい補正は検索支援に限り、安全判定には使わない。"""
    names = list_recipe_ingredient_names(db, user.id, include_standard=False)
    ranked = [
        (score, name.casefold(), name)
        for name in names
        if (score := suggestion_score(query, name)) is not None
    ]
    return [name for _, _, name in sorted(ranked)[:10]]


@router.get("", response_model=list[RecipeResponse])
def list_recipes(
    meal_type: str | None = None, user=Depends(get_current_user), db: Session = Depends(get_db)
) -> list[RecipeResponse]:
    query = db.query(Recipe).filter(_visible_to_user(user.id))
    if meal_type:
        query = query.filter(Recipe.meal_type == meal_type)
    counts = _like_counts(db, user.id)
    favorites = _favorites(db, user.id)
    return [_to_response(r, counts, favorites) for r in query.order_by(Recipe.name).all()]


@router.get("/search", response_model=RecipeSearchResponse)
def search_recipes(
    keyword: str | None = Query(default=None, description="レシピ名・作り方の部分一致検索"),
    meal_type: str | None = Query(default=None, description="main | side | soup | staple"),
    ingredient: str | None = Query(default=None, description="材料名の部分一致検索"),
    max_cook_time: int | None = Query(default=None, ge=1, description="最大調理時間（分）"),
    sort: str = Query(default="relevance", pattern="^(relevance|name|liked)$", description="relevance | name | liked"),
    page: int = Query(default=1, ge=1),
    per_page: int = Query(default=20, ge=1, le=100),
    user=Depends(get_current_user),
    db: Session = Depends(get_db),
) -> RecipeSearchResponse:
    query = db.query(Recipe).filter(_visible_to_user(user.id))

    if meal_type:
        query = query.filter(Recipe.meal_type == meal_type)
    if max_cook_time is not None:
        query = query.filter(Recipe.cook_time_minutes <= max_cook_time)

    recipes = query.all()
    if keyword and keyword.strip():
        recipes = [recipe for recipe in recipes if any(
            keyword_matches(keyword, text)
            for text in [recipe.name, recipe.instructions or "", *[ing.get("name", "") for ing in recipe.ingredients]]
        )]

    # 材料は JSON の Unicode エスケープで保存されるため LIKE 不可。
    # デコードしてから Python 側で部分一致フィルタする。
    relevance: dict[str, int] = {}
    if ingredient:
        scored = []
        for recipe in recipes:
            scores = [
                score
                for ing in recipe.ingredients
                if (score := match_score(ingredient, ing.get("name", ""))) is not None
            ]
            if scores:
                relevance[recipe.id] = min(scores)
                scored.append(recipe)
        recipes = scored

    counts = _like_counts(db, user.id)
    favorites = _favorites(db, user.id)
    if sort == "liked":
        recipes.sort(key=lambda r: (-counts.get(r.id, 0), r.name))
    elif sort == "relevance" and ingredient:
        recipes.sort(key=lambda r: (relevance.get(r.id, 99), r.name))
    else:
        recipes.sort(key=lambda r: r.name)

    total = len(recipes)
    total_pages = (total + per_page - 1) // per_page if total else 0
    start = (page - 1) * per_page
    page_items = recipes[start : start + per_page]

    return RecipeSearchResponse(
        recipes=[_to_response(r, counts, favorites) for r in page_items],
        total=total,
        page=page,
        per_page=per_page,
        total_pages=total_pages,
    )


@router.get("/allergens")
def allergen_catalog(user=Depends(get_current_user)) -> dict:
    return ALLERGEN_CATALOG


@router.get("/ingredients", response_model=list[str])
def list_ingredients(recipe_only: bool = False, user=Depends(get_current_user), db: Session = Depends(get_db)) -> list[str]:
    """レシピで使われている食材名の一覧（重複なし）。アレルギー登録の選択肢に使う。"""
    return list_recipe_ingredient_names(db, user.id, include_standard=not recipe_only)


@router.post("", response_model=RecipeResponse, status_code=status.HTTP_201_CREATED)
def create_recipe(payload: RecipeCreate, user=Depends(get_current_user), db: Session = Depends(get_db)) -> RecipeResponse:
    if db.query(Recipe).filter(Recipe.name == payload.name).first():
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="同じ名前のレシピが既に存在します")
    recipe = Recipe(
        name=payload.name,
        meal_type=payload.meal_type,
        ingredients=[i.model_dump() for i in payload.ingredients],
        instructions=payload.instructions,
        cook_time_minutes=payload.cook_time_minutes,
        cuisine=payload.cuisine,
        age_min_months=payload.age_min_months,
        age_max_months=max(payload.age_min_months, payload.age_max_months),
        is_official=False,
        owner_id=user.id,
        is_public=payload.is_public,
    )
    if payload.image_data:
        recipe.photo = RecipePhoto(data=normalize_photo(payload.image_data))
    db.add(recipe)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="同じ名前のレシピが既に存在します")
    db.refresh(recipe)
    return _to_response(recipe, _like_counts(db, user.id), _favorites(db, user.id))


@router.get("/mine", response_model=list[RecipeResponse])
def list_my_recipes(user=Depends(get_current_user), db: Session = Depends(get_db)) -> list[RecipeResponse]:
    recipes = db.query(Recipe).filter(Recipe.owner_id == user.id, Recipe.is_official.is_(False)).order_by(Recipe.name).all()
    counts = _like_counts(db, user.id)
    favorites = _favorites(db, user.id)
    return [_to_response(recipe, counts, favorites) for recipe in recipes]


@router.get("/favorites", response_model=list[RecipeResponse])
def list_favorites(user=Depends(get_current_user), db: Session = Depends(get_db)) -> list[RecipeResponse]:
    recipes = (
        db.query(Recipe)
        .join(RecipeFavorite, RecipeFavorite.recipe_id == Recipe.id)
        .filter(RecipeFavorite.user_id == user.id, _visible_to_user(user.id))
        .order_by(Recipe.name)
        .all()
    )
    favorite_ids = {recipe.id for recipe in recipes}
    counts = _like_counts(db, user.id)
    return [_to_response(recipe, counts, favorite_ids) for recipe in recipes]


@router.get("/{recipe_id}", response_model=RecipeResponse)
def get_recipe(recipe_id: str, user=Depends(get_current_user), db: Session = Depends(get_db)) -> RecipeResponse:
    recipe = db.query(Recipe).filter(Recipe.id == recipe_id, _visible_to_user(user.id)).first()
    if recipe is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="レシピが見つかりません")
    return _to_response(recipe, _like_counts(db, user.id), _favorites(db, user.id))


@router.put("/{recipe_id}", response_model=RecipeResponse)
def update_recipe(
    recipe_id: str, payload: RecipeUpdate, user=Depends(get_current_user), db: Session = Depends(get_db)
) -> RecipeResponse:
    recipe = db.query(Recipe).filter(Recipe.id == recipe_id, Recipe.owner_id == user.id, Recipe.is_official.is_(False)).first()
    if recipe is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="レシピが見つかりません")

    if payload.name is not None:
        duplicate = db.query(Recipe).filter(Recipe.name == payload.name, Recipe.id != recipe.id).first()
        if duplicate:
            raise HTTPException(status_code=409, detail="同じ名前のレシピが既に存在します")
        recipe.name = payload.name
    if payload.meal_type is not None:
        recipe.meal_type = payload.meal_type
    if payload.ingredients is not None:
        recipe.ingredients = [i.model_dump() for i in payload.ingredients]
    if payload.instructions is not None:
        recipe.instructions = payload.instructions
    if "cook_time_minutes" in payload.model_fields_set:
        recipe.cook_time_minutes = payload.cook_time_minutes
    if "image_data" in payload.model_fields_set:
        if payload.image_data is None:
            recipe.photo = None
        else:
            data = normalize_photo(payload.image_data)
            if recipe.photo is None:
                recipe.photo = RecipePhoto(data=data)
            else:
                recipe.photo.data = data
    if payload.cuisine is not None:
        recipe.cuisine = payload.cuisine
    if payload.age_min_months is not None:
        recipe.age_min_months = payload.age_min_months
    if payload.age_max_months is not None:
        recipe.age_max_months = payload.age_max_months
    if recipe.age_min_months > recipe.age_max_months:
        raise HTTPException(status_code=422, detail="対象月齢の上限は下限以上にしてください")
    if payload.is_public is not None and not recipe.is_official:
        recipe.is_public = payload.is_public
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="同じ名前のレシピが既に存在します")
    db.refresh(recipe)
    return _to_response(recipe, _like_counts(db, user.id), _favorites(db, user.id))


@router.delete("/{recipe_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_recipe(recipe_id: str, user=Depends(get_current_user), db: Session = Depends(get_db)) -> None:
    recipe = db.query(Recipe).filter(Recipe.id == recipe_id, Recipe.owner_id == user.id, Recipe.is_official == False).first()
    if recipe is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="レシピが見つかりません")
    db.query(RecipeFavorite).filter(RecipeFavorite.recipe_id == recipe.id).delete(synchronize_session=False)
    db.query(RecipeLike).filter(RecipeLike.recipe_id == recipe.id).delete(synchronize_session=False)
    db.delete(recipe)
    db.commit()


@router.post("/{recipe_id}/favorite", response_model=RecipeResponse)
def toggle_favorite(recipe_id: str, user=Depends(get_current_user), db: Session = Depends(get_db)) -> RecipeResponse:
    recipe = db.query(Recipe).filter(Recipe.id == recipe_id, _visible_to_user(user.id)).first()
    if recipe is None:
        raise HTTPException(status_code=404, detail="レシピが見つかりません")
    favorite = db.query(RecipeFavorite).filter(RecipeFavorite.user_id == user.id, RecipeFavorite.recipe_id == recipe_id).first()
    if favorite:
        db.delete(favorite)
    else:
        db.add(RecipeFavorite(user_id=user.id, recipe_id=recipe_id))
    db.commit()
    return _to_response(recipe, _like_counts(db, user.id), _favorites(db, user.id))


@router.get("/{recipe_id}/image")
def get_recipe_image(recipe_id: str, user=Depends(get_current_user), db: Session = Depends(get_db)) -> Response:
    recipe = db.query(Recipe).filter(Recipe.id == recipe_id, _visible_to_user(user.id)).first()
    if recipe is None or recipe.photo is None:
        raise HTTPException(status_code=404, detail="画像が見つかりません")
    return Response(content=recipe.photo.data, media_type="image/webp",
                    headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"})
