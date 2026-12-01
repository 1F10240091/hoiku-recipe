"""登録済みレシピから献立を選定するサービス。

レシピマスタ（DB）に登録された料理から、保育園の昼食・冷蔵庫の在庫・
アレルギー・好き嫌い・前日の夕食を考慮した夕食献立を選定する。

AIで新規レシピを生成せず、DB内の全候補を条件判定・スコアリングする。
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta

from app.models import Recipe
from app.services.allergens import matches_allergen
from app.services.meal_overlap import lunch_groups, main_groups


@dataclass
class GeneratedMenu:
    """1 日分の生成献立。"""

    date: date
    menu_text: str
    dishes: list[str]
    recipe_ids: list[str]
    engine: str = "rule_based"


def _matches_ingredient(ingredient: str, target: str) -> bool:
    """食材・原材料を共通のアレルゲン照合ルールで判定する。"""
    return matches_allergen(ingredient, target)


def _recipe_has_allergen(recipe: Recipe, allergens: list[str]) -> bool:
    """レシピの使用食品にアレルゲンが含まれるか判定する。"""
    if not allergens:
        return False
    recipe_ingredients = " ".join(" ".join([str(i.get("name", "")), *[str(component) for component in i.get("components", [])]]) for i in recipe.ingredients)
    return any(_matches_ingredient(a, recipe_ingredients) for a in allergens)


def _shared_names(a: list[str], b: list[str]) -> bool:
    """2つの献立に同じ料理が含まれているか判定する。"""
    basics = {"ごはん", "白ごはん", "みそ汁"}
    sa = set(a) - basics
    sb = set(b) - basics
    return bool(sa & sb)


def generate_menus(
    *,
    child_name: str,
    start_date: date,
    days: int,
    allergies: list[str],
    preferences: list[str],
    nursery_menus: list[str],
    nursery_menus_by_date: dict[date, str] | None = None,
    yesterday_menu: str | None = None,
    inventory: list[str] | None = None,
    recipes: list[Recipe] | None = None,
    child_age_months: int | None = None,
) -> list[GeneratedMenu]:
    """指定日数分の夕食献立をレシピマスタから選定する。

    Args:
        child_name: お子様の名前。
        start_date: 生成開始日。
        days: 生成する日数（1〜7）。
        allergies: アレルギー食材リスト。
        preferences: 好き嫌い（除外希望）リスト。
        nursery_menus: 保育園の昼食献立テキスト（重複回避用）。
        yesterday_menu: 前日の夕食献立テキスト。週の境目（日曜→月曜など）を
            またいでも漏れなく重複を避けるため、開始日前日の夕食を渡す。
        inventory: 冷蔵庫の在庫食材リスト。
        recipes: レシピマスタ。None の場合は DB から全件取得する。

    Returns:
        日付ごとの GeneratedMenu のリスト。
    """
    inventory = inventory or []
    recipe_list = recipes if recipes is not None else []

    if nursery_menus_by_date is not None:
        result = []
        previous = yesterday_menu
        usage_counts: dict[str, int] = {}
        for offset in range(days):
            day = start_date + timedelta(days=offset)
            daily = _generate_rule_based(
                child_name=child_name, start_date=day, days=1,
                allergies=allergies, preferences=preferences,
                nursery_menus=[nursery_menus_by_date.get(day, "")],
                yesterday_menu=previous, recipes=recipe_list,
                inventory=inventory, child_age_months=child_age_months,
                usage_counts=usage_counts,
            )
            result.extend(daily)
            for menu in daily:
                for recipe_id in menu.recipe_ids:
                    usage_counts[recipe_id] = usage_counts.get(recipe_id, 0) + 1
            previous = daily[0].menu_text if daily else previous
        return result

    return _generate_rule_based(
        child_name=child_name,
        start_date=start_date,
        days=days,
        allergies=allergies,
        preferences=preferences,
        nursery_menus=nursery_menus,
        yesterday_menu=yesterday_menu,
        recipes=recipe_list,
        inventory=inventory,
        child_age_months=child_age_months,
    )


def _generate_rule_based(
    *,
    child_name: str,
    start_date: date,
    days: int,
    allergies: list[str],
    preferences: list[str],
    nursery_menus: list[str],
    yesterday_menu: str | None,
    recipes: list[Recipe],
    inventory: list[str] | None = None,
    child_age_months: int | None = None,
    usage_counts: dict[str, int] | None = None,
) -> list[GeneratedMenu]:
    """レシピマスタからルールベースで献立を選定する。

    アレルギー・好き嫌いを除外し、保育園の昼食・前日の夕食・今週内の
    既選献立と主菜が重複しない組み合わせを順に選ぶ。
    在庫がある食材を使うレシピを優先的に選ぶ。
    """
    inventory = inventory or []
    usage_counts = usage_counts or {}
    inventory_lower = {inv.lower() for inv in inventory}
    allergens = [a.lower() for a in allergies + preferences]
    nursery_text = " ".join(nursery_menus)
    lunch_ingredients = lunch_groups(nursery_text, recipes)
    yesterday_dishes = _extract_dishes(yesterday_menu) if yesterday_menu else []

    age_eligible = [
        r for r in recipes
        if child_age_months is None
        or getattr(r, "age_min_months", 12) <= child_age_months <= getattr(r, "age_max_months", 72)
    ]
    mains = [r for r in age_eligible if r.meal_type == "main" and not _recipe_has_allergen(r, allergens)]
    soups = [r for r in age_eligible if r.meal_type == "soup" and not _recipe_has_allergen(r, allergens)]
    sides = [r for r in age_eligible if r.meal_type == "side" and not _recipe_has_allergen(r, allergens)]
    staples = [r for r in age_eligible if r.meal_type == "staple" and not _recipe_has_allergen(r, allergens)]

    def _uses_inventory(recipe: Recipe) -> int:
        """レシピが在庫食材をいくつ使っているかカウント（優先度用）。"""
        return sum(1 for ing in recipe.ingredients if ing.get("name", "").lower() in inventory_lower)

    # 在庫を使うレシピを優先するため、主菜をスコア順にソート
    scored_mains = []
    for main in mains:
        if _recipe_has_allergen(main, allergens):
            continue
        if any(_matches_ingredient(main.name, part) for part in nursery_text.split("・")):
            continue
        score = _uses_inventory(main)
        scored_mains.append((score, main))
    scored_mains.sort(key=lambda x: (
        bool(main_groups(x[1]) & lunch_ingredients),
        usage_counts.get(x[1].id, 0), -x[0],
    ))

    selected: list[list[Recipe]] = []
    for _, main in scored_mains:
        if _shared_names([main.name], yesterday_dishes):
            continue
        if any(_shared_names([main.name], [prev[0].name]) for prev in selected):
            continue
        combo = [main]
        cuisine = getattr(main, "cuisine", "和") or "和"
        same_soup = [s for s in soups if (getattr(s, "cuisine", "和") or "和") == cuisine]
        soup_options = sorted(same_soup or soups, key=lambda s: usage_counts.get(s.id, 0))
        soup = next((s for s in soup_options if not _shared_names([main.name], [s.name])), None)
        if soup:
            combo.append(soup)
        same_sides = [s for s in sides if (getattr(s, "cuisine", "和") or "和") == cuisine]
        side_options = same_sides or sides
        if side_options:
            scored_sides = sorted(side_options, key=lambda s: (usage_counts.get(s.id, 0), -_uses_inventory(s)))
            combo.append(scored_sides[len(selected) % len(scored_sides)])
        same_staples = [s for s in staples if (getattr(s, "cuisine", "和") or "和") == cuisine]
        staple_options = same_staples or staples
        staple = next((s for s in staple_options if s.name != main.name), None)
        if staple:
            combo.append(staple)
        selected.append(combo)

    if not selected:
        # すべての主菜が使えない場合は、アレルゲン判定済みの最小構成で代替
        fallback = [r for r in age_eligible if not _recipe_has_allergen(r, allergens)]
        combo = [fallback[0]] if fallback else []
        selected = [combo] * days

    result: list[GeneratedMenu] = []
    for i in range(days):
        d = start_date + timedelta(days=i)
        combo = selected[i % len(selected)]
        dishes = [r.name for r in combo]
        result.append(
            GeneratedMenu(
                date=d,
                menu_text=f"{child_name} さんの夕食（{d}）\n{'・'.join(dishes)}",
                dishes=dishes,
                engine="rule_based",
                recipe_ids=[r.id for r in combo],
            )
        )
    return result


def _extract_dishes(menu_text: str) -> list[str]:
    """献立テキストから・区切りの料理名リストを取り出す。"""
    dishes: list[str] = []
    for line in menu_text.splitlines():
        line = line.strip()
        if not line or "：" in line:
            continue
        for part in line.split("・"):
            part = part.strip()
            if part and part not in dishes:
                dishes.append(part)
    return dishes
