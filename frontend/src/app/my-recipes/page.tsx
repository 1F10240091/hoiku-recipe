"use client";

import { useEffect, useRef, useState } from "react";
import { prepareRecipeImage } from "@/lib/recipe-image";
import AppNav from "@/components/AppNav";
import RecipePhoto from "@/components/RecipePhoto";
import styles from "./editor.module.css";
import RecipeCard from "@/components/RecipeCard";
import { api, type Recipe } from "@/lib/api";
import { useRequireAuth } from "@/lib/useRequireAuth";

function ingredientRow(id: number, item?: Recipe["ingredients"][number]) {
  return {
    id, name: item?.name ?? "", quantity: item?.quantity ?? "", unit: item?.unit ?? "",
    components: item?.components?.join("、") ?? "",
    original: item,
  };
}

export default function MyRecipesPage() {
  const ready = useRequireAuth();
  const [name, setName] = useState("");
  const [mealType, setMealType] = useState("main");
  const [cuisine, setCuisine] = useState("和");
  const [time, setTime] = useState("20");
  const [ingredients, setIngredients] = useState([ingredientRow(0)]);
  const nextId = useRef(1);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [photoVersion, setPhotoVersion] = useState<Record<string, number>>({});
  const [dirty, setDirty] = useState(false);

  const [instructions, setInstructions] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [imageData, setImageData] = useState<string | null | undefined>(undefined);
  const [imageError, setImageError] = useState("");
  const [preparingImage, setPreparingImage] = useState(false);
  const imageInput = useRef<HTMLInputElement>(null);
  const imageVersion = useRef(0);
  const [saveError, setSaveError] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  const resetForm = () => {
    setEditingId(null);
    setDirty(false); setName(""); setIngredients([ingredientRow(nextId.current++)]); setInstructions("");
    setMealType("main"); setCuisine("和"); setTime("20");
    setSaveError("");
    removeImage();
  };

  const startEdit = (recipe: Recipe) => {
    if (saving || (dirty && !window.confirm("入力中の変更を破棄して編集しますか？"))) return;
    setDirty(false);
    setEditingId(recipe.id);
    setName(recipe.name);
    setMealType(recipe.meal_type);
    setCuisine(recipe.cuisine || "和");
    setTime(String(recipe.cook_time_minutes || ""));
    setIngredients(recipe.ingredients.length
      ? recipe.ingredients.map(item => ingredientRow(nextId.current++, item))
      : [ingredientRow(nextId.current++)]);
    setInstructions(recipe.instructions || "");
    setMessage(""); setSaveError("");
    removeImage();
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const selectImage = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const version = ++imageVersion.current;
    const file = event.target.files?.[0];
    if (!file) { setPreparingImage(false); return; }
    setImageError("");
    setPreparingImage(true);
    try {
      const data = await prepareRecipeImage(file);
      if (version === imageVersion.current) setImageData(data);
    } catch (error) {
      if (version === imageVersion.current) setImageError(error instanceof Error ? error.message : "写真を読み込めませんでした。");
    } finally { if (version === imageVersion.current) setPreparingImage(false); }
  };
  const removeImage = (clear = false) => {
    imageVersion.current += 1;
    setImageData(clear ? null : undefined); setImageError(""); setPreparingImage(false);
    if (imageInput.current) imageInput.current.value = "";
  };
  const [mine, setMine] = useState<Recipe[]>([]);
  const [favorites, setFavorites] = useState<Recipe[]>([]);
  const [actionError, setActionError] = useState("");

  const editing = mine.find(recipe => recipe.id === editingId);

  useEffect(() => {
    if (ready) api.listRecipeIngredients().then(setSuggestions).catch(() => setSuggestions([]));
  }, [ready]);

  const reload = async () => {
    setActionError("");
    const [own, saved] = await Promise.all([api.listMyRecipes(), api.listFavoriteRecipes()]);
    setMine(own);
    setFavorites(saved);
  };

  useEffect(() => {
    if (ready) reload().catch((err: unknown) => setActionError(err instanceof Error ? err.message : "読み込みに失敗しました"));
  }, [ready]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving || preparingImage || imageError) return;
    if (!name.trim() || !instructions.trim()) {
      setSaveError("料理名と作り方を入力してください。");
      return;
    }
    const rows = ingredients.filter(row => row.name.trim() || row.quantity.trim() || row.unit.trim() || row.components.trim());
    if (!rows.length || rows.some(row => !row.name.trim())) {
      setSaveError("材料名を入力してください。使わない行は空欄のままにできます。");
      return;
    }
    setSaving(true);
    setSaveError("");
    setMessage("");
    try {
      const payload = {
        name: name.trim(), meal_type: mealType, cuisine,
        cook_time_minutes: time ? Number(time) : null,
        ingredients: rows.map(row => ({
          name: row.name.trim(), quantity: row.quantity.trim(), unit: row.unit.trim(),
          components: row.original?.components?.join("、") === row.components
            ? row.original.components
            : row.components.split(/[、,，|｜]/).map(value => value.trim()).filter(Boolean),
        })),
        instructions: instructions.trim(),
      };
      const saved = editingId
        ? await api.updateRecipe(editingId, imageData === undefined ? payload : { ...payload, image_data: imageData })
        : await api.createRecipe({ ...payload, image_data: imageData, age_min_months: 12, age_max_months: 72, is_public: false });
      setMine(items => editingId ? items.map(item => item.id === saved.id ? saved : item) : [saved, ...items]);
      setFavorites(items => items.map(item => item.id === saved.id ? saved : item));
      if (imageData !== undefined) {
        setPhotoVersion(versions => ({ ...versions, [saved.id]: (versions[saved.id] ?? 0) + 1 }));
      }
      setMessage(editingId ? "レシピを更新しました。" : "マイレシピに保存しました。");
      resetForm();
      formRef.current?.scrollIntoView({ block: "start" });
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "保存に失敗しました");
    } finally { setSaving(false); }
  };

  const togglePublic = async (recipe: Recipe) => {
    setActionError("");
    try {
      const updated = await api.updateRecipe(recipe.id, { is_public: !recipe.is_public });
      setMine((items) => items.map((item) => item.id === updated.id ? updated : item));
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "公開設定を更新できませんでした。");
    }
  };

  const removeRecipe = async (recipe: Recipe) => {
    if (!window.confirm("「" + recipe.name + "」を削除しますか？")) return;
    setActionError("");
    try {
      await api.deleteRecipe(recipe.id);
      if (editingId === recipe.id) resetForm();
      setMine((items) => items.filter((item) => item.id !== recipe.id));
      setFavorites(items => items.filter(item => item.id !== recipe.id));
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "レシピを削除できませんでした。");
    }
  };

  if (!ready) return null;
  return <main className="main"><AppNav /><div id="page-content" tabIndex={-1} className="container" style={{ paddingBottom: 80 }}>
    <div className="page-header"><p className="page-header__en">MY RECIPES</p><h1 className="page-header__title">マイレシピ</h1><p className="page-header__subtitle">家庭の料理を登録すると、献立提案の候補に加えられます。</p></div>
    <a className={styles.jump} href="#my-list">登録したレシピを見る（{mine.length}件）↓</a>
    <form ref={formRef} className={styles.editor} onSubmit={submit} onChange={() => { setDirty(true); setMessage(""); setSaveError(""); }}>
      {message && <div className="alert alert--success" role="status">{message}</div>}
      <h2>{editing ? editing.name + " を編集" : "新しいレシピ"}</h2>
      <p>{editing?.is_public ? "公開中のレシピです。保存すると写真を含む変更が公開されます。" : "自分だけが見られる非公開のレシピです。"}</p>
      <fieldset disabled={saving} className="recipe-post-fields">
      <div className={styles.basic}>
      <div className={styles.photo}>
        {imageData === undefined && editing?.has_image && <RecipePhoto recipe={editing} />}
        <label htmlFor="recipe-photo" className="form-field__label">料理の写真（任意・1枚）</label>
        <p id="recipe-photo-hint" className="note">JPEG・PNG・WebP／4MB以下。写真はレシピと同じ公開範囲で保存されます。</p>
        <input id="recipe-photo" ref={imageInput} type="file" accept="image/jpeg,image/png,image/webp" onChange={selectImage} aria-describedby="recipe-photo-hint" />
        {preparingImage && <p role="status">写真を準備しています...</p>}
        {imageError && <p className="alert alert--error" role="alert">{imageError}</p>}
        {imageData && <div className="recipe-photo-preview">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="recipe-photo" src={imageData} alt="投稿する料理の写真プレビュー" />
        </div>}
        {(imageData || imageError || (editing?.has_image && imageData === undefined)) &&
          <button type="button" onClick={() => { setDirty(true); removeImage(!imageError); }}>{imageError ? "選択を取り消す" : "写真を外す"}</button>}
        {editing?.has_image && imageData !== undefined && <button type="button" onClick={() => removeImage()}>元の写真に戻す</button>}
      </div>
      <div>
      <label className="form-field"><span className="form-field__label">料理名</span><input className="input" maxLength={100} placeholder="例：鶏の照り焼き" value={name} onChange={(e) => setName(e.target.value)} required /></label>
      <div className="form-grid"><label className="form-field"><span className="form-field__label">分類</span><select className="select" value={mealType} onChange={(e) => setMealType(e.target.value)}><option value="main">主菜</option><option value="side">副菜</option><option value="soup">汁物</option><option value="staple">主食</option></select></label><label className="form-field"><span className="form-field__label">料理ジャンル</span><select className="select" value={cuisine} onChange={(e) => setCuisine(e.target.value)}><option value="和">和食</option><option value="洋">洋食</option><option value="中">中華</option></select></label><label className="form-field"><span className="form-field__label">所要時間（分）</span><input className="input" type="number" min="1" value={time} onChange={(e) => setTime(e.target.value)} /></label></div>
      </div></div>
      <h3>材料</h3>
      <datalist id="foods">{suggestions.map(food => <option key={food} value={food} />)}</datalist>
      <datalist id="units">{["g","ml","個","本","枚","袋","大さじ","小さじ","少々","適量"].map(unit => <option key={unit} value={unit} />)}</datalist>
      {ingredients.map((row, index) => {
        const change = (field: "name" | "quantity" | "unit" | "components", value: string) =>
          setIngredients(items => items.map(item => item.id === row.id ? { ...item, [field]: value } : item));
        return <div className={styles.row} key={row.id}>
          <label>材料名<input list="foods" className="input" placeholder="鶏もも肉" value={row.name} onChange={e => change("name", e.target.value)} /></label>
          <label>分量<input className="input" placeholder="200" value={row.quantity} onChange={e => change("quantity", e.target.value)} /></label>
          <label>単位<input className="input" list="units" placeholder="g" value={row.unit} onChange={e => change("unit", e.target.value)} /></label>
          <button
            type="button"
            className={styles.remove}
            aria-label={`材料の${index + 1}行目を削除`}
            title="材料を削除"
            disabled={ingredients.length === 1}
            onClick={() => {
              setDirty(true);
              setIngredients(items => items.filter(item => item.id !== row.id));
            }}
          >×</button>
          <details className={styles.components} open={Boolean(row.original?.components?.length)}>
            <summary>加工品の原材料{row.components ? "（入力済み）" : "（任意）"}</summary>
            <label>商品表示の原材料を「、」で区切って入力<input className="input" placeholder="小麦、大豆" value={row.components} onChange={e => change("components", e.target.value)} /></label>
          </details>
        </div>;
      })}
      <button type="button" className={styles.add} onClick={() => {
        const row = ingredientRow(nextId.current++);
        setIngredients([...ingredients, row]);
        requestAnimationFrame(() => formRef.current?.querySelectorAll<HTMLInputElement>('input[list="foods"]').item(ingredients.length)?.focus());
      }}>＋ 材料を追加</button>
      <p className="note">アレルギー照合には材料名と入力した原材料を使います。商品の成分や調理中の混入は確認できません。</p>
      <label className={styles.steps}>作り方<textarea className="textarea" rows={5} value={instructions} onChange={e => setInstructions(e.target.value)} placeholder={"手順ごとに改行して入力できます。\n例：玉ねぎを薄切りにする。"} required /></label>
      {saveError && <div className="alert alert--error" role="alert">{saveError}</div>}
      <div className={styles.actions}><button className="button" disabled={saving || preparingImage || Boolean(imageError)}>{saving ? "保存中..." : editingId ? "変更を保存" : "マイレシピに保存"}</button>
      {editingId && <button type="button" className="button button--secondary" onClick={() => { if (!dirty || window.confirm("変更を破棄しますか？")) { resetForm(); setMessage(""); } }}>編集をキャンセル</button>}</div>
      </fieldset>
    </form>
    <section className="recipe-library-section" id="my-list">
      <h2 className="home-section-title">自分が投稿したレシピ（{mine.length}）</h2>
      {actionError && <div className="alert alert--error" role="alert">{actionError}</div>}
      {mine.length === 0 ? <div className="card"><p>まだ登録したレシピはありません。</p></div> : <div className="recipe-grid">{mine.map((recipe) => <div key={recipe.id}><RecipeCard key={photoVersion[recipe.id] ?? 0} recipe={recipe} /><div className="recipe-owner-actions"><button type="button" className="button button--secondary button--sm" disabled={saving} onClick={() => startEdit(recipe)}>編集</button><button className="button button--secondary button--sm" disabled={saving} onClick={() => togglePublic(recipe)}>{recipe.is_public ? "公開中・非公開にする" : "非公開・公開する"}</button><button className="button button--danger button--sm" disabled={saving} onClick={() => removeRecipe(recipe)}>削除</button></div></div>)}</div>}
    </section>
    <section className="recipe-library-section">
      <h2 className="home-section-title">お気に入り（{favorites.length}）</h2>
      {favorites.length === 0 ? <div className="card"><p>レシピの♡を押すとここに保存されます。</p></div> : <div className="recipe-grid">{favorites.map((recipe) => <RecipeCard key={recipe.id + ":" + (photoVersion[recipe.id] ?? 0)} recipe={recipe} />)}</div>}
    </section>
  </div></main>;
}
