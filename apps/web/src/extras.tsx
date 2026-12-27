import { useState } from "react";
import { api, BASE, download, native } from "./api";
import { shareFile, shrink } from "./admissions";
import { Field, Form, State, useLoad } from "./ui";

export const photo = (id: string) => `${BASE}/public/photos/${id}`;
const le = (c: number) => `Le ${(c / 100).toFixed(2)}`;

export function ImagePick({ label, path }: { label: string; path: string }) {
  const [msg, setMsg] = useState("");
  return (
    <label className="block text-sm font-medium">
      {label}
      <input
        type="file"
        accept="image/*"
        className="block"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          try {
            setMsg("Uploading…");
            await api(path, "PUT", await shrink(f));
            setMsg("Saved.");
          } catch (x) {
            setMsg((x as Error).message);
          }
        }}
      />
      {msg && <span role="status">{msg}</span>}
    </label>
  );
}

async function view(r: any) {
  const b = await download(`/prior-records/${r._id}`);
  if (native) return shareFile(b, r.mime);
  Object.assign(document.createElement("a"), {
    href: URL.createObjectURL(b),
    download: `record.${r.mime.split("/")[1]}`,
  }).click();
}

export function PriorUpload({ id }: { id: string }) {
  return (
    <details>
      <summary>Add records from a previous school</summary>
      <Form
        submit="Upload record"
        action={async (_, f) => {
          const file = f.get("file") as File;
          await api(
            `/me/children/${id}/prior-records?${new URLSearchParams({ previousSchool: String(f.get("previousSchool")), year: String(f.get("year")) })}`,
            "POST",
            await shrink(file),
          );
        }}
      >
        <Field label="Previous school" name="previousSchool" />
        <Field label="Year" name="year" />
        <label className="block text-sm">
          Photo or PDF
          <input type="file" name="file" required accept="image/jpeg,image/png,application/pdf" className="block" />
        </label>
      </Form>
    </details>
  );
}

export function SchoolExtras({ id }: { id: string }) {
  const records = useLoad<any[]>(`/schools/${id}/prior-records`),
    bills = useLoad<any[]>(`/schools/${id}/bills`);
  return (
    <>
      <h2 className="text-xl font-semibold">Previous-school records (uploaded by parents, not verified)</h2>
      <State {...records} retry={records.load} />
      {records.data?.length === 0 && <p>None.</p>}
      {records.data?.map((r) => (
        <button key={r._id} className="block underline" onClick={() => view(r).catch((e) => alert(e.message))}>
          {r.studentId.fullName}: {r.previousSchool}, {r.year}
        </button>
      ))}
      {!!bills.data?.length && (
        <>
          <h2 className="text-xl font-semibold">LearnUp subscription</h2>
          {bills.data.map((b) => (
            <p key={b._id}>
              {le(b.amount)}, covers to {b.coversUntil}: {b.reference ? "paid" : "unpaid"}
            </p>
          ))}
        </>
      )}
    </>
  );
}

export function Billing() {
  const bills = useLoad<any[]>("/platform/bills"),
    over = useLoad<any>("/platform/overview"),
    products = useLoad<any[]>("/products");
  return (
    <>
      <h2 className="text-xl font-semibold">School billing</h2>
      {over.data && (
        <Form
          submit="Raise bill"
          action={async (d) => {
            await api("/platform/bills", "POST", d);
            await bills.load();
          }}
        >
          <label className="block text-sm">
            School
            <select className="input" name="schoolId">
              {over.data.schools.map((s: any) => (
                <option key={s._id} value={s._id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <Field label="Amount (Le)" name="amount" type="number" step="0.01" />
          <Field label="Covers until" name="coversUntil" type="date" />
        </Form>
      )}
      {bills.data?.map((b) => (
        <div key={b._id} className="card">
          {b.schoolId.name}: {le(b.amount)}
          <Form
            submit="Mark bill paid"
            action={async (d) => {
              await api(`/platform/bills/${b._id}/paid`, "POST", d);
              await bills.load();
            }}
          >
            <Field label="Payment reference" name="reference" />
          </Form>
        </div>
      ))}
      {products.data?.map((p) => (
        <ImagePick key={p._id} label={`Photo for ${p.name}`} path={`/platform/products/${p._id}/image`} />
      ))}
    </>
  );
}
