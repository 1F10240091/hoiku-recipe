"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useMutation } from "@/lib/useMutation";
import MutationStatus from "@/components/MutationStatus";
import AllergyScope from "@/components/AllergyScope";
import AppNav from "@/components/AppNav";
import MealCalendar from "@/components/MealCalendar";
import LikeButton from "@/components/LikeButton";
import {
  api,
  type Child,
  type GenerateResponse,
  type LikesSummary,
  type ShoppingItem,
} from "@/lib/api";
import { useRequireAuth } from "@/lib/useRequireAuth";

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString("ja-JP", {
    month: "short",
    day: "numeric",
    weekday: "short",
  });
}

export default function MealPlanPage() {
  const authReady = useRequireAuth();
  const inventoryMutation = useMutation();
  const [children, setChildren] = useState<Child[]>([]);
  const [selectedChild, setSelectedChild] = useState("");
  const [date, setDate] = useState(() => {
    const today = new Date();
    return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  });
  const [days, setDays] = useState(7);
  const [generating, setGenerating] = useState(false);
  const [mealPlan, setMealPlan] = useState<GenerateResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [inventory, setInventory] = useState<ShoppingItem[]>([]);
  const [newInventoryItem, setNewInventoryItem] = useState("");
  const [loadingInventory, setLoadingInventory] = useState(true);
  const [likes, setLikes] = useState<LikesSummary>({ liked: [], counts: {} });

  useEffect(() => {
    if (!authReady) return;
    Promise.all([api.listChildren(), api.listInventory()])
      .then(([list, inv]) => {
        setChildren(list);
        const requested = new URLSearchParams(window.location.search).get("child");
        if (list.length) setSelectedChild(list.find(child => child.id === requested)?.id ?? list[0].id);
        setInventory(inv);
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "読み込みに失敗しました"))
      .finally(() => setLoadingInventory(false));
    api.listLikes().then(setLikes).catch(() => undefined);
  }, [authReady]);

  const handleGenerate = async () => {
    if (generating || !selectedChild || !date) return;
    setMealPlan(null);
    setGenerating(true);
    setError(null);
    try {
      const result = await api.generateRecipe(selectedChild, date, days);
      setMealPlan(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "献立の生成に失敗しました");
    } finally {
      setGenerating(false);
    }
  };

  const handleAddInventory = async () => {
    const name = newInventoryItem.trim();
    if (!name) return;
    await inventoryMutation.run("在庫を追加中", async () => {
      const item = await api.addInventory(name);
      setInventory((current) => [...current, item]); setNewInventoryItem("");
    }, "在庫を追加しました。");
  };
  const handleDeleteInventory = async (id: string) => {
    await inventoryMutation.run("在庫を削除中", async () => {
      await api.deleteInventory(id); setInventory((current) => current.filter((item) => item.id !== id));
    }, "在庫を削除しました。");
  };

  const isLiked = (mealId: string, recipeId: string) =>
    likes.liked.some(
      (l) => l.meal_id === mealId && l.recipe_id === recipeId,
    );

  const handleToggled = (
    mealId: string,
    recipeId: string,
    liked: boolean,
    count: number,
  ) => {
    setLikes((prev) => {
      const others = prev.liked.filter(
        (l) => !(l.meal_id === mealId && l.recipe_id === recipeId),
      );
      return {
        liked: liked
          ? [...others, { meal_id: mealId, recipe_id: recipeId }]
          : others,
        counts: { ...prev.counts, [recipeId]: count },
      };
    });
  };

  return (
    <main className="main">
      <AppNav />
      <div id="page-content" tabIndex={-1} className="container" style={{ paddingBottom: 80 }}>
        <div className="page-header">
          <p className="page-header__en">MENU PLAN</p>
          <h1 className="page-header__title">こんだて提案</h1>
          <p className="page-header__subtitle">
            園の給食、お子さんの情報、冷蔵庫の在庫をもとに、1〜7日分の夕食を提案します。
          </p>
        </div>

        <MutationStatus {...inventoryMutation} />
        {/* 在庫の事前確認・編集 */}
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="inventory-heading">
            <h2 className="card__title" style={{ margin: 0 }}>冷蔵庫の在庫</h2>
            <span className="note" style={{ fontSize: 14 }}>
              在庫がある食材を使うレシピを優先して提案します
            </span>
          </div>
          {loadingInventory ? (
            <div className="loading">読み込み中...</div>
          ) : (
            <>
              <div className="input-row" style={{ marginBottom: 8 }}>
                <input
                  aria-label="在庫に追加する食材名"
                  value={newInventoryItem}
                  onChange={(e) => setNewInventoryItem(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && handleAddInventory()}
                  placeholder="食材名（例: 玉ねぎ、豚肉、卵）"
                  className="input"
                />
                <button
                  className="button"
                  onClick={handleAddInventory}
                  disabled={!newInventoryItem.trim() || Boolean(inventoryMutation.pending)}
                >
                  追加
                </button>
              </div>
              {inventory.length === 0 ? (
                <p className="card__text">在庫はまだありません。よく使う食材を追加しておくと提案が無駄なくなります。</p>
              ) : (
                <ul className="list">
                  {inventory.map((item) => (
                    <li key={item.id ?? item.name} className="list__item" style={{ justifyContent: "space-between" }}>
                      <span>{item.name}：{item.quantity || "数量未登録"}</span>
                      <button
                        disabled={Boolean(inventoryMutation.pending)}
                        onClick={() => handleDeleteInventory(item.id!)}
                        className="button button--danger button--sm"
                        style={{ padding: "4px 10px", fontSize: 13 }}
                      >
                        削除
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>

        {!loadingInventory && children.length === 0 && (
          <div className="card"><p>献立を提案するため、お子さんの情報を登録してください。</p>
            <Link href="/dashboard" className="button">お子さんを登録する</Link></div>
        )}
        <AllergyScope />
{/* 献立生成フォーム */}
        <div className="card" style={{ marginBottom: 16 }}>
          <label className="form-field">
            <span className="form-field__label">お子さん</span>
            <select
              value={selectedChild}
              disabled={generating}
              onChange={(e) => { setSelectedChild(e.target.value); setMealPlan(null); }}
              className="select"
            >
              {children.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="form-field">
            <span className="form-field__label">開始日</span>
            <input
              type="date"
              value={date}
              disabled={generating}
              onChange={(e) => { setDate(e.target.value); setMealPlan(null); }}
              className="input"
            />
          </label>
          <label className="form-field">
            <span className="form-field__label">日数</span>
            <select
              value={days}
              disabled={generating}
              onChange={(e) => { setDays(Number(e.target.value)); setMealPlan(null); }}
              className="select"
            >
              {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                <option key={n} value={n}>
                  {n} 日分
                </option>
              ))}
            </select>
          </label>
          {error && <div className="alert alert--error" role="alert">{error}</div>}
          <button
            className="button"
            onClick={handleGenerate}
            disabled={!selectedChild || !date || generating}
            style={{ width: "100%", padding: 14, fontSize: 18, marginTop: 8 }}
          >
            {generating ? "献立を選んでいます..." : "献立を生成する"}
          </button>
        </div>

        {/* 提案結果：1週間分を一塊で表示 */}
        {mealPlan && mealPlan.meals.length > 0 && (
          <div style={{ marginTop: 24 }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                flexWrap: "wrap",
                marginBottom: 12,
              }}
            >
              <h2 style={{ margin: 0 }}>
                提案された献立（{mealPlan.meals.length} 日分）
              </h2>
              {mealPlan.meals[0].ingredients.engine === "openai_freeform" ? (
                <span className="badge">AI（Gemini）が考案</span>
              ) : (
                <span className="badge badge--muted">
                  ルールベース（登録レシピから選定）
                </span>
              )}
            </div>
            <div className="meal-plan-days">
              <MealCalendar key={mealPlan.meals[0].id} meals={mealPlan.meals}>{(meal) => {
                const recipeIds =
                  (meal.ingredients.recipe_ids as string[] | undefined) ?? [];
                const dishNames =
                  (meal.ingredients.dishes as string[] | undefined) ?? [];
                const isFreeform = meal.ingredients.engine === "openai_freeform";
                const menuLines = meal.menu_text.split("\n");
                const menuBody = menuLines.slice(1).join("\n").trim() || meal.menu_text;
                return (
                  <section className="meal-plan-day card" key={meal.id}>
                    <h3 className="meal-plan-day__date">{formatDate(meal.date)}</h3>
                    {isFreeform || recipeIds.length === 0 ? (
                      <p className="meal-plan-day__text">{menuBody}</p>
                    ) : (
                      recipeIds.map((recipeId, index) => {
                        const name = dishNames[index] ?? "料理";
                        return (
                          <div className="meal-plan-day__dish" key={`${meal.id}-${recipeId}`}>
                            <Link href={`/recipe-master/${recipeId}`} className="meal-plan-day__name">
                              {name}
                            </Link>
                            <LikeButton
                              mealId={meal.id}
                              recipeId={recipeId}
                              recipeName={name}
                              liked={isLiked(meal.id, recipeId)}
                              count={likes.counts[recipeId] ?? 0}
                              onToggled={handleToggled}
                            />
                          </div>
                        );
                      })
                    )}
                    {isFreeform && recipeIds.map((recipeId, index) => {
                      const name = dishNames[index] ?? "料理";
                      return (
                        <div className="meal-plan-day__dish" key={`${meal.id}-${recipeId}`}>
                          <Link href={`/recipe-master/${recipeId}`} className="meal-plan-day__name">
                            {name}
                          </Link>
                          <LikeButton
                            mealId={meal.id}
                            recipeId={recipeId}
                            recipeName={name}
                            liked={isLiked(meal.id, recipeId)}
                            count={likes.counts[recipeId] ?? 0}
                            onToggled={handleToggled}
                          />
                        </div>
                      );
                    })}
                  </section>
                );
              }}</MealCalendar>
            </div>
            <p className="note" style={{ marginTop: 12, fontSize: 14 }}>
              登録レシピからの自動提案です。食材表示と調理方法を確認し、お子さんに合う量や形に調整してください。
            </p>
            <div className="action-links" style={{ marginTop: 16, display: "flex", gap: 12, flexWrap: "wrap" }}>
              <Link href={"/recipes?child=" + encodeURIComponent(selectedChild)} className="button">
                提案の記録を見る
              </Link>
              <Link href="/shopping" className="button button--secondary">
                買い物メモを確認・編集
              </Link>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
