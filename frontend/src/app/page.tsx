import Link from "next/link";
import Image from "next/image";
import photos from "@/lib/recipe-photos.json";
import AllergyScope from "@/components/AllergyScope";
import styles from "./page.module.css";

const steps = [
  ["園の献立表を読み込む", "写真やPDFから給食を読み取り、日付と料理名を確認して保存します。"],
  ["夕食をまとめて決める", "お子さんの年齢や苦手な食材、冷蔵庫の中身をもとに、最大7日分を提案します。"],
  ["買い物メモを確認する", "選んだ日数分の材料をまとめて、家にある食材の量と買い足すものを確認できます。"],
];

export default function Home() {
  return <div className={styles.page}>
    <header className={styles.header}>
      <strong>ほいくレシピ</strong>
      <Link href="/login">ログイン</Link>
    </header>
    <main>
      <section className={styles.hero}>
        <div className={styles.intro}>
          <h1>給食に合わせて、<br />今日の夜ごはん。</h1>
          <p>園の献立表を読み込むと、給食と主な食材が重なりにくい夕食を提案します。献立選びから買い物まで、まとめて準備できます。</p>
          <div className={styles.actions}>
            <Link className={styles.primary} href="/sample">登録せずに試す →</Link>
            <Link href="/register">新規登録する</Link>
          </div>
        </div>
        <figure className={styles.example}>
          <Image src={"/recipe-photos/" + photos["鶏の照り焼き"]} alt="鶏の照り焼き" width={640} height={480} priority unoptimized />
          <figcaption>
            <small>夕食の提案例</small>
            <h2>鶏の照り焼き</h2>
            <p>給食は鮭の塩焼き。夜は冷蔵庫の鶏もも肉を使って、甘辛い照り焼きに。</p>
          </figcaption>
        </figure>
      </section>
      <section className={styles.steps}>
        <h2>給食表から買い物メモまで</h2>
        <ol>{steps.map(([title, body]) => <li key={title}><h3>{title}</h3><p>{body}</p></li>)}</ol>
      </section>
      <AllergyScope />
    </main>
  </div>;
}
