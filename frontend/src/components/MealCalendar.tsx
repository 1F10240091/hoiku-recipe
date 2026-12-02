"use client";

import { useState, type ReactNode } from "react";
import type { SuggestedMeal } from "@/lib/api";

export default function MealCalendar({ meals, children }: {
  meals: SuggestedMeal[];
  children: (meal: SuggestedMeal) => ReactNode;
}) {
  const [selected, setSelected] = useState(meals[0].date);
  const [month, setMonth] = useState(selected.slice(0, 7));
  const [year, number] = month.split("-").map(Number);
  const first = new Date(year, number - 1, 1).getDay();
  const days = new Date(year, number, 0).getDate();
  const byDate = new Map<string, SuggestedMeal[]>();
  for (const meal of meals) {
    const group = byDate.get(meal.date) ?? [];
    group.push(meal);
    byDate.set(meal.date, group);
  }
  function move(offset: number) {
    const date = new Date(year, number - 1 + offset, 1);
    const next = date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0");
    setMonth(next);
    setSelected([...byDate.keys()].filter(day => day.startsWith(next)).sort()[0] ?? next + "-01");
  }
  return <section className="card" aria-label="提案献立カレンダー">
    <div className="child-card-actions">
      <button className="button button--secondary" onClick={() => move(-1)}>前月</button>
      <h2>{year}年{number}月</h2>
      <button className="button button--secondary" onClick={() => move(1)}>翌月</button>
    </div>
    <div className="menu-calendar">
      {["日","月","火","水","木","金","土"].map(day => <div key={day}>{day}</div>)}
      {Array.from({length: first}, (_, i) => <div key={"blank" + i} />)}
      {Array.from({length: days}, (_, i) => {
        const day = month + "-" + String(i + 1).padStart(2, "0");
        const entries = byDate.get(day) ?? [];
        const names = entries.flatMap(meal => Array.isArray(meal.ingredients.dishes) && meal.ingredients.dishes.length
          ? meal.ingredients.dishes : [meal.menu_text.replace(/・/g, "\n")]);
        return <button type="button" key={day} className="menu-calendar__day" aria-pressed={selected === day}
          aria-label={day + (entries.length ? " 献立あり" : " 献立なし")} onClick={() => setSelected(day)}>
          <strong>{i + 1}</strong>
          <span className="menu-calendar__summary">{names.join("\n") || "—"}</span>
          {!!entries.length && <span className="menu-calendar__marker" aria-hidden="true">●</span>}
        </button>;
      })}
    </div>
    {byDate.has(selected) ? byDate.get(selected)!.map(children) : <p>{selected} の提案はありません。</p>}
  </section>;
}
