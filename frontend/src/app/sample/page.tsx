"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import AllergyScope from "@/components/AllergyScope";
import { DEMO_RECIPES } from "@/lib/demo-data";
import { matchesAllergen } from "@/lib/allergens";
import photos from "@/lib/recipe-photos.json";
import styles from "./sample.module.css";

const lunches = ["鮭の塩焼き", "鶏の照り焼き", "肉じゃが", "オムライス", "カレーライス", "さばの味噌煮", "和風ハンバーグ"];
const weekdays = ["月", "火", "水", "木", "金", "土", "日"];
const recipes = DEMO_RECIPES.filter(recipe => lunches.includes(recipe.name));
const stockOptions = ["鶏もも肉", "玉ねぎ", "にんじん", "じゃがいも", "卵"];
const mainFoods: Record<string, string> = {
  鮭の塩焼き: "鮭", 鶏の照り焼き: "鶏肉", 肉じゃが: "牛肉", オムライス: "卵",
  カレーライス: "豚肉", さばの味噌煮: "さば", 和風ハンバーグ: "豚肉",
};

function foodGroup(name: string) {
  if (name === "豚ひき肉") return "豚肉";
  if (name === "鶏もも肉") return "鶏肉";
  return name;
}

export default function SamplePage() {
  const [day, setDay] = useState(0);
  const [menu, setMenu] = useState(lunches);
  const [allergy, setAllergy] = useState("");
  const [dislike, setDislike] = useState("");
  const [stock, setStock] = useState(["鶏もも肉"]);
  const [offsets, setOffsets] = useState<number[]>([]);
  const available = recipes.filter(r => !r.ingredients.some(item =>
    (allergy && matchesAllergen(allergy, item.name)) || item.name === dislike));
  const inStock = (r: typeof recipes[number]) => r.ingredients.filter(i => stock.includes(i.name));
  const uses = new Map<string, number>();
  let previous = "";
  const plans: { dinner: (typeof recipes)[number] | undefined; candidates: typeof recipes; main: string }[] = [];
  for (const [i, lunch] of menu.entries()) {
    const main = mainFoods[lunch];
    const candidates = available.filter(r => !r.ingredients.some(item => foodGroup(item.name) === main))
      .sort((a, b) =>
        Number(a.id === previous) - Number(b.id === previous) ||
        (uses.get(a.id) ?? 0) - (uses.get(b.id) ?? 0) ||
        inStock(b).length - inStock(a).length);
    const dinner = candidates.length ? candidates[(offsets[i] ?? 0) % candidates.length] : undefined;
    if (dinner) {
      uses.set(dinner.id, (uses.get(dinner.id) ?? 0) + 1);
      previous = dinner.id;
    }
    plans.push({ dinner, candidates, main });
  }
  const { dinner, candidates, main } = plans[day];
  const ingredients = dinner?.ingredients ?? [];
  const shopping = ingredients.filter(item => !stock.includes(item.name) && item.name !== "水");
  const photoName = dinner?.name === "さばの味噌煮" ? "さばのみそ煮" : dinner?.name;
  return <main className={styles.sample}>
    <Link href="/">← ほいくレシピ</Link>
    <h1>給食に合わせて夕食を選ぶ</h1>
    <p>架空の1週間の給食表を読み込んだ例です。設定はこのページだけで使います。</p>
    <section className={styles.panel}>
      <h2>お子さんと冷蔵庫の設定</h2>
      <div className={styles.controls}>
        <label>アレルギーの例<select value={allergy} onChange={e => { setAllergy(e.target.value); setOffsets([]); }}>
          <option value="">指定なし</option>{["卵","乳","さけ","さば"].map(a => <option key={a}>{a}</option>)}
        </select></label>
        <label>苦手な食材<select value={dislike} onChange={e => { setDislike(e.target.value); setOffsets([]); }}>
          <option value="">指定なし</option>{["にんじん","玉ねぎ","牛肉"].map(a => <option key={a}>{a}</option>)}
        </select></label>
      </div>
      <p>サンプルでは材料名だけを照合します。加工品の原材料や調理中の混入は確認できません。</p>
      <fieldset><legend>家にある食材（必要量があるもの）</legend>
        {stockOptions.map(name => <label key={name}><input type="checkbox" checked={stock.includes(name)} onChange={e => {
          setStock(e.target.checked ? [...stock, name] : stock.filter(s => s !== name));
          setOffsets([]);
        }} />{name}</label>)}
      </fieldset>
    </section>
    <h2>今週の夕食候補</h2>
    <div className={styles.week} role="group" aria-label="夕食を確認する曜日">{plans.map(({dinner}, i) =>
      <button key={i} aria-label={weekdays[i] + "曜日 " + (dinner?.name ?? "候補なし")} aria-pressed={day === i} onClick={() => setDay(i)}><b>{weekdays[i]}</b>{dinner?.name ?? "候補なし"}</button>
    )}</div>
    <section className={styles.panel}>
      <label>{weekdays[day]}曜日の給食（例）<select value={menu[day]} onChange={e => {
        setMenu(menu.map((name,i) => i === day ? e.target.value : name));
        setOffsets([]);
      }}>{lunches.map(name => <option key={name}>{name}</option>)}</select></label>
      {dinner ? <>
        <div className={styles.dish}>
          <Image src={"/recipe-photos/" + photos[photoName as keyof typeof photos]} alt={dinner.name} width={400} height={400} unoptimized />
          <div aria-live="polite">
            <h2>{dinner.name}</h2>
            <p>2人分の目安 · 約{dinner.cook_time_minutes}分</p>
            <p>給食の「{main}」と重ならない材料を使います。{inStock(dinner).length > 0 && "家にある" + inStock(dinner).map(i => i.name).join("、") + "が使えます。"}</p>
            {candidates.length > 1 && <button className={styles.next} onClick={() => setOffsets(plans.map((_, i) => (offsets[i] ?? 0) + Number(i === day)))}>別の候補を見る</button>}
          </div>
        </div>
        <h3>材料（2人分）</h3>
        <ul>{ingredients.map(i => <li key={i.name}>{i.name}　{i.quantity}{i.unit}</li>)}</ul>
        <h3>作り方</h3>
        {dinner.instructions.split("\n").map(step => <p key={step}>{step}</p>)}
        <h3>{weekdays[day]}曜日の買い物メモ</h3>
        <p>家にある食材と水を除いています。</p>
        <ul>{shopping.map(i => <li key={i.name}>{i.name}　{i.quantity}{i.unit}</li>)}</ul>
        {!shopping.length && <p>買い足すものはありません。</p>}
      </> : <p>条件に合う候補がありません。給食や食材の設定を確認してください。</p>}
    </section>
    <AllergyScope />
    <Link className="button" href="/register">登録して自分の献立を作る</Link>
  </main>;
}
