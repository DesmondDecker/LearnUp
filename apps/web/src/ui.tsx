import { FormEvent, ReactNode, useCallback, useEffect, useState } from "react";
import { api, save, saved } from "./api";

export const Field = ({ label, ...p }: { label: string } & React.InputHTMLAttributes<HTMLInputElement>) => (
  <label className="block text-sm font-medium">
    {label}
    <input className="input mt-1" required {...p} />
  </label>
);

const STAY_OPEN =
  /^(Sign in|Create account|Search|Activate|Send to school|Send reply|Save decision|Save attendance|Set new password|Place order|Request transfer|Send answer|Upload record)/;

export function Form({
  action,
  submit,
  children,
}: {
  action: (d: Record<string, string>, f: FormData) => Promise<unknown>;
  submit: string;
  children: ReactNode;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [done, setDone] = useState(false);
  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget,
      data = new FormData(form);
    setBusy(true);
    setError("");
    setDone(false);
    try {
      await action(Object.fromEntries(data) as Record<string, string>, data);
      form.reset();
      setDone(true);
      setTimeout(() => setDone(false), 3000);
    } catch (x) {
      setError((x as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const form = (
    <form onSubmit={onSubmit} className={STAY_OPEN.test(submit) ? "card space-y-3" : "space-y-3"}>
      {children}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      {done && (
        <p role="status" className="toast">
          ✓ Done
        </p>
      )}
      <button className="btn w-full" disabled={busy}>
        {busy ? "Please wait…" : submit}
      </button>
    </form>
  );
  return STAY_OPEN.test(submit) ? (
    form
  ) : (
    <details className="card">
      <summary>{submit}</summary>
      {form}
    </details>
  );
}

export function useLoad<T>(path: string) {
  const [data, setData] = useState<T | undefined>(() => saved<T>(path)),
    [error, setError] = useState("");
  const load = useCallback(
    () =>
      api<T>(path).then(
        (d) => {
          setData(d);
          save(path, d);
          setError("");
        },
        (e) => {
          if (!e.message.startsWith("No connection")) {
            save(path, undefined);
            setData(undefined);
          }
          setError(e.message);
        },
      ),
    [path],
  );
  useEffect(() => {
    setData(saved<T>(path));
    load();
  }, [load]);
  return { data, error, load };
}

export const State = ({ error, data, retry }: { error: string; data: unknown; retry: () => void }) =>
  error ? (
    <div role="alert" className="card">
      {!!data && "Showing your saved copy. "}
      {error}{" "}
      <button className="underline" onClick={retry}>
        Try again
      </button>
    </div>
  ) : !data ? (
    <div className="space-y-3" role="status">
      <span className="sr-only">Loading…</span>
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-20 animate-pulse rounded-2xl bg-slate-200/70" />
      ))}
    </div>
  ) : null;

export function Auto({ run }: { run: () => unknown }) {
  useEffect(() => {
    run();
  }, []);
  return (
    <p role="status" className="animate-pulse py-4 text-sm text-slate-500">
      Loading…
    </p>
  );
}
