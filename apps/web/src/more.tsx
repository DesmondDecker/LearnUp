import { useState } from "react";
import { api } from "./api";
import { photo } from "./extras";
import { Field, Form, State, useLoad } from "./ui";

export function Pager({ page, set, more }: { page: number; set: (n: number) => void; more: boolean }) {
  return (
    <div className="flex gap-4">
      {page > 1 && (
        <button className="underline" onClick={() => set(page - 1)}>
          Previous page
        </button>
      )}
      {more && (
        <button className="underline" onClick={() => set(page + 1)}>
          Next page
        </button>
      )}
    </div>
  );
}

export function Site({ id }: { id: string }) {
  const { data: s, error, load } = useLoad<any>(`/public/site/${id}`);
  if (!s)
    return (
      <main className="p-4">
        <State data={s} error={error} retry={load} />
      </main>
    );
  return (
    <main className="mx-auto max-w-2xl space-y-4 p-4">
      <header className="rounded-2xl bg-navy p-6 text-white">
        {s.logo && <img src={photo(s.logo)} alt="" className="h-16 w-16 rounded-lg" />}
        <h1 className="text-3xl font-bold">{s.name}</h1>
        <p>{s.site?.headline ?? `${s.town}, ${s.district}`}</p>
      </header>
      {s.about && <p className="whitespace-pre-line">{s.about}</p>}
      {s.site?.sections?.map((x: string) => {
        const [title, ...rest] = x.split("|");
        return (
          <section key={x}>
            <h2 className="text-xl font-semibold">{title.trim()}</h2>
            <p>{rest.join("|").trim()}</p>
          </section>
        );
      })}
      {s.photos?.map((p: string) => (
        <img key={p} src={photo(p)} alt={s.name} loading="lazy" className="w-full rounded-2xl" />
      ))}
      {s.events.length > 0 && (
        <section>
          <h2 className="text-xl font-semibold">Coming up</h2>
          {s.events.map((e: any) => (
            <p key={e._id}>
              {e.start}: {e.title}
            </p>
          ))}
        </section>
      )}
      <p>
        {s.address}{" "}
        {s.phone && (
          <a className="underline" href={`tel:${s.phone}`}>
            {s.phone}
          </a>
        )}
      </p>
      <a className="btn block content-center text-center" href="/account">
        Apply through LearnUp
      </a>
    </main>
  );
}

export function SchoolSetup({ id }: { id: string }) {
  const [msg, setMsg] = useState("");
  const send = async (d: Record<string, string>) => {
    setMsg("");
    await api(`/schools/${id}/profile`, "PATCH", d);
    setMsg("Saved.");
  };
  return (
    <>
      <h2 className="text-xl font-semibold">School website</h2>
      <a className="underline" href={`/site/${id}`}>
        View website (verified schools)
      </a>
      <Form submit="Publish website" action={send}>
        <Field label="Headline" name="headline" />
        <label className="block text-sm">
          Sections, one per line as Title | text
          <textarea className="input" name="sections" required />
        </label>
      </Form>
      <h2 className="text-xl font-semibold">Admission age rules</h2>
      <Form submit="Save age rules" action={send}>
        <label className="block text-sm">
          One per line, such as Class 1: 5-8. Saving replaces all rules.
          <textarea className="input" name="ageRules" />
        </label>
      </Form>
      {msg && <p role="status">{msg}</p>}
    </>
  );
}
