"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api, isDemoMode } from "@/lib/api";

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [pending, setPending] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [demo, setDemo] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pending || demo) return;
    setError(null);
    setPending(true);
    try {
      const res = await api.login(username, password);
      localStorage.setItem("token", res.access_token);
      const next = new URLSearchParams(window.location.search).get("next");
      const destination = new URL(next?.startsWith("/") && !next.startsWith("//") ? `.${next}` : "/dashboard", window.location.origin);
      const isInternal = !destination.pathname.startsWith("//") && !["/login", "/register"].includes(destination.pathname);
      router.replace(isInternal ? destination.pathname + destination.search + destination.hash : "/dashboard");
    } catch (err) {
      setPending(false);
      setError(err instanceof Error ? err.message : "ログインに失敗しました");
    }
  };

  const handleDemoLogin = async () => {
    setError(null);
    setDemo(true);
    setPending(true);
    try {
      const res = await api.login("デモユーザー", "password123");
      localStorage.setItem("token", res.access_token);
      router.push("/dashboard");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "デモログインに失敗しました",
      );
      setDemo(false);
    }
  };

  return (
    <main className="auth-page">
      <div className="auth-card">
        <Link className="legal-page__back" href="/">← ほいくレシピ</Link>
        <h1 className="auth-card__title">ログイン</h1>
        <form
          onSubmit={handleSubmit}
          style={{ display: "flex", flexDirection: "column", gap: 16 }}
        >
          <label className="auth-label" htmlFor="username">ユーザーネーム</label>
          <input id="username" autoComplete="username"
            type="text"
            placeholder="ユーザーネーム"
            aria-label="ユーザーネーム"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            required
            className="input"
          />
          <div className="password-heading">
            <label htmlFor="password">パスワード</label>
            <button type="button" aria-controls="password" onClick={() => setShowPassword(value => !value)}>
              {showPassword ? "隠す" : "表示"}
            </button>
          </div>
          <input id="password" autoComplete="current-password"
            type={showPassword ? "text" : "password"}
            placeholder="パスワード"
            aria-label="パスワード"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            className="input"
          />
          {error && <div className="alert alert--error" role="alert">{error}</div>}
          <button type="submit" className="button button--full" disabled={pending || demo}>
            {pending ? "ログイン中…" : "ログイン"}
          </button>
          {isDemoMode() && (
            <button
              type="button"
              onClick={handleDemoLogin}
              disabled={demo || pending}
              className="button button--secondary button--full"
            >
              {demo ? "ログイン中..." : "デモを試す（バックエンド不要）"}
            </button>
          )}
        </form>
        <p className="auth-card__footer">
          アカウントをお持ちでない方は <Link href="/register">新規登録</Link>
        </p>
      </div>
    </main>
  );
}
