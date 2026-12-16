"use client";

import { useState, type ReactNode } from "react";
import MenuMonth from "./MenuMonth";
import type { SuggestedMeal } from "@/lib/api";

export default function MealCalendar({ meals, children }: {
  meals: SuggestedMeal[];
  children: (meal: SuggestedMeal) => ReactNode;
}) {
  const [selected, setSelected] = useState(meals[0].date);
  const month = selected.slice(0, 7);
  const entries = meals.map(meal => ({
    date: meal.date,
    dishes: Array.isArray(meal.ingredients.dishes) && meal.ingredients.dishes.length
      ? meal.ingredients.dishes : meal.menu_text.split(/[・\n]/),
  }));
  const details = meals.filter(meal => meal.date === selected);

  return <section className="card" aria-label="提案献立カレンダー">
    <MenuMonth month={month} selected={selected} kind="dinner" entries={entries} onSelect={setSelected} />
    {details.map(children)}
    {!details.length && meals.some(meal => meal.date.startsWith(month)) &&
      <p>{selected} の提案はありません。</p>}
  </section>;
}
