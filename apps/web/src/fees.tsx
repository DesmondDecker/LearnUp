import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { Pager } from "./more";
import { api, native } from "./api";
import { shareFile } from "./admissions";
import { Field, Form, State, useLoad, Auto } from "./ui";

const le = (c: number) => `Le ${(c / 100).toLocaleString(undefined, { minimumFractionDigits: 2 })}`;
const due = (i: any) => i.amount - i.discount - i.paid;
const clean = (d: object) => Object.fromEntries(Object.entries(d).filter(([, v]) => v));
const Pick = ({ label, name, options }: { label: string; name: string; options: [string, string][] }) => (
  <label className="block text-sm">
    {label}
    <select className="input" name={name}>
      {options.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </select>
  </label>
);

export function Finance() {
  const { id } = useParams();
  const [page, setPage] = useState(1);
  const { data, error, load } = useLoad<any>(`/schools/${id}/finance?page=${page}`);
  // Stays the same if a save is retried after a dropped connection, so a payment is never recorded twice.
  const [key, setKey] = useState(() => crypto.randomUUID());
  const post = async (path: string, body: object) => {
    await api(`/schools/${id}/${path}`, "POST", clean(body));
    await load();
  };
  if (!data) return <State data={data} error={error} retry={load} />;
  const open: [string, string][] = data.invoices
    .filter((i: any) => due(i) > 0)
    .map((i: any) => [i._id, `${i.studentId.fullName}: ${i.title}, ${le(due(i))}`]);
  return (
    <>
      <h1 className="text-2xl font-bold">School fees</h1>
      <p>
        Billed {le(data.totals.billed)}, collected {le(data.totals.paid)}, outstanding{" "}
        {le(data.totals.billed - data.totals.paid)}
      </p>
      <Pager page={page} set={setPage} more={data.invoices.length === 50} />
      <Form submit="Charge fee" action={(d) => post("charges", d)}>
        <Field label="Fee name" name="title" />
        <Field label="Amount (Le)" name="amount" type="number" step="0.01" />
        <Field label="First due date" name="dueDate" type="date" />
        <Field
          label="Monthly instalments (1 to 12)"
          name="instalments"
          type="number"
          min="1"
          max="12"
          defaultValue="1"
        />
        <Pick
          label="Whole class"
          name="classId"
          options={[["", "None"], ...data.classes.map((c: any) => [c._id, c.name] as [string, string])]}
        />
        <Pick
          label="Or one student"
          name="studentId"
          options={[
            ["", "None"],
            ...data.students.map((e: any) => [e.studentId._id, e.studentId.fullName] as [string, string]),
          ]}
        />
      </Form>
      {open.length > 0 && (
        <>
          <Form
            submit="Record payment"
            action={async ({ invoiceId, ...d }) => {
              await post(`invoices/${invoiceId}/payments`, { ...d, key });
              setKey(crypto.randomUUID());
            }}
          >
            <Pick label="Invoice" name="invoiceId" options={open} />
            <Field label="Amount received (Le)" name="amount" type="number" step="0.01" />
            <Pick
              label="Method"
              name="method"
              options={[
                ["cash", "Cash"],
                ["bank", "Bank"],
                ["mobile_money", "Mobile money"],
              ]}
            />
            <Field label="Transaction reference (not needed for cash)" name="reference" required={false} />
          </Form>
          <Form submit="Apply discount" action={({ invoiceId, ...d }) => post(`invoices/${invoiceId}/discount`, d)}>
            <Pick label="Invoice" name="invoiceId" options={open} />
            <Field label="Total discount or scholarship (Le)" name="discount" type="number" step="0.01" />
            <Field label="Reason" name="reason" />
          </Form>
        </>
      )}
      {data.invoices.some((i: any) => !i.paid) && (
        <Form
          submit="Cancel fee"
          action={async (d) => {
            await api(`/schools/${id}/invoices/${d.invoiceId}`, "DELETE");
            await load();
          }}
        >
          <Pick
            label="Fee raised by mistake"
            name="invoiceId"
            options={data.invoices
              .filter((i: any) => !i.paid)
              .map((i: any) => [i._id, `${i.studentId.fullName}: ${i.title}`])}
          />
        </Form>
      )}
      <h2 className="text-xl font-semibold">Recent payments</h2>
      {data.payments.length === 0 && <p>No payments yet.</p>}
      {data.payments.map((p: any) => (
        <div key={p._id} className="card">
          {p.receipt}: {le(p.amount)} {p.reversedReason && `(reversed: ${p.reversedReason})`}
        </div>
      ))}
      {data.payments.some((p: any) => !p.reversedReason) && (
        <Form submit="Reverse payment" action={({ pid, reason }) => post(`payments/${pid}/reverse`, { reason })}>
          <Pick
            label="Receipt"
            name="pid"
            options={data.payments
              .filter((p: any) => !p.reversedReason)
              .map((p: any) => [p._id, `${p.receipt}, ${le(p.amount)}`])}
          />
          <Field label="Reason" name="reason" />
        </Form>
      )}
    </>
  );
}

async function receipt(p: any, i: any) {
  const file = new Blob(
    [
      `LearnUp receipt ${p.receipt}\n${i.schoolId.name}\n${i.title}\n${le(p.amount)} by ${p.method.replace("_", " ")} on ${p.createdAt.slice(0, 10)}${p.reversedReason ? "\nREVERSED" : ""}\n`,
    ],
    { type: "text/plain" },
  );
  if (native) return shareFile(file, "text/plain");
  Object.assign(document.createElement("a"), { href: URL.createObjectURL(file), download: `${p.receipt}.txt` }).click();
}

export function ChildFees({ id }: { id: string }) {
  const [data, setData] = useState<any>(),
    [error, setError] = useState("");
  return (
    <div>
      {!data && <Auto run={() => api(`/me/children/${id}/fees`).then(setData, (e) => setError(e.message))} />}
      {error && <p role="alert">{error}</p>}
      {data?.invoices.length === 0 && <p>No fees charged.</p>}
      {data?.invoices.map((i: any) => (
        <div key={i._id} className="mt-2 text-sm">
          <b>{i.title}</b>, {i.schoolId.name}: {due(i) ? `${le(due(i))} due ${i.dueDate}` : "Paid in full"}
          {data.payments
            .filter((p: any) => p.invoiceId === i._id)
            .map((p: any) => (
              <p key={p._id}>
                Receipt {p.receipt}: {le(p.amount)} on {p.createdAt.slice(0, 10)}
                {p.reversedReason && " (reversed)"}{" "}
                <button className="underline" onClick={() => receipt(p, i).catch((e) => setError(e.message))}>
                  Save receipt
                </button>
              </p>
            ))}
        </div>
      ))}
    </div>
  );
}

export function Alerts() {
  const [page, setPage] = useState(1);
  const { data, error, load } = useLoad<any[]>(`/notifications?page=${page}`);
  useEffect(() => {
    addEventListener("alerts-new", load);
    return () => removeEventListener("alerts-new", load);
  }, [load]);
  return (
    <>
      <h1 className="text-2xl font-bold">Alerts</h1>
      <State data={data} error={error} retry={load} />
      {data?.length === 0 && <p>No alerts yet.</p>}
      {data?.some((n) => !n.read) && (
        <button
          className="underline"
          onClick={() =>
            api("/notifications/read", "POST").then(
              () => {
                load();
                dispatchEvent(new Event("alerts-read"));
              },
              (e) => alert(e.message),
            )
          }
        >
          Mark all as read
        </button>
      )}
      {data?.map((n) => (
        <div key={n._id} className="card">
          <h2 className={n.read ? "" : "font-bold"}>
            {n.title}
            {!n.read && " (new)"}
          </h2>
          <p className="text-sm">{n.body}</p>
        </div>
      ))}
      <Pager page={page} set={setPage} more={data?.length === 50} />
    </>
  );
}
