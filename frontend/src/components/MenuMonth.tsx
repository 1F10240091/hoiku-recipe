import styles from "./MenuMonth.module.css";

type Props = {
  month: string;
  selected: string;
  kind: "lunch" | "dinner" | "draft";
  entries: { date: string; dishes: string[] }[];
  onSelect: (day: string) => void;
};

function dateKey(date: Date) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}

export default function MenuMonth({ month, selected, kind, entries, onSelect }: Props) {
  const [year, number] = month.split("-").map(Number);
  const first = new Date(year, number - 1, 1).getDay();
  const days = new Date(year, number, 0).getDate();
  const today = dateKey(new Date());
  const menus = new Map<string, string[]>();
  for (const { date, dishes } of entries) {
    if (date) menus.set(date, [...(menus.get(date) ?? []), ...dishes]);
  }
  const dates = [...menus.keys()].sort();
  const count = dates.filter(day => day.startsWith(month + "-")).length;
  const label = { lunch: "給食", draft: "読み取り結果", dinner: "夕食の提案" }[kind];

  function move(offset: number) {
    const start = dateKey(new Date(year, number - 1 + offset, 1));
    const next = start.slice(0, 7);
    onSelect(dates.find(day => day.startsWith(next + "-")) ?? start);
  }

  return <div className={styles.calendar} data-kind={kind}>
    <div className={styles.toolbar}>
      <span className={styles.count} aria-live="polite">{label} {count}日分</span>
      <div className={styles.navigation}>
        <button type="button" aria-label="前月" onClick={() => move(-1)}>‹</button>
        <h2 aria-live="polite">{year}年{number}月</h2>
        <button type="button" aria-label="翌月" onClick={() => move(1)}>›</button>
      </div>
      <button type="button" className={styles.today} onClick={() => onSelect(dateKey(new Date()))}>今日</button>
    </div>
    <div className={styles.grid}>
      {["日", "月", "火", "水", "木", "金", "土"].map(day =>
        <span className={styles.weekday} key={day}>{day}</span>)}
      {Array.from({ length: first }, (_, i) => <span key={"blank" + i} />)}
      {Array.from({ length: days }, (_, i) => {
        const day = month + "-" + String(i + 1).padStart(2, "0");
        const dishes = menus.get(day);
        const summary = dishes?.join("\n");
        return <button key={day} type="button" className={styles.day}
          aria-label={day + (dishes ? " " + (summary || "献立あり") : " 献立なし")}
          aria-current={day === today ? "date" : undefined}
          aria-pressed={selected === day} data-filled={Boolean(dishes)}
          onClick={() => onSelect(day)}>
          <strong>{i + 1}</strong>
          {dishes && <span className={styles.summary}>{summary}</span>}
        </button>;
      })}
    </div>
    {!count && <p className={styles.empty}>{kind === "dinner" ? "この月の夕食の提案はありません。" :
      kind === "draft" ? "この月の読み取り結果はありません。" : "この月の献立は未登録です。"}</p>}
  </div>;
}
