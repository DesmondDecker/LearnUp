import { useState } from "react";
import { WhatsAppCode } from "./office";
import { api, native } from "./api";
import { Field, Form, State, useLoad } from "./ui";

const clean = (d: object) => Object.fromEntries(Object.entries(d).filter(([, v]) => v));

export function Reset() {
  const config = useLoad<{ whatsapp: boolean }>("/auth/config");
  const [open, setOpen] = useState(false),
    [done, setDone] = useState(false);
  if (!open)
    return (
      <button className="block underline" onClick={() => setOpen(true)}>
        Forgot your password?
      </button>
    );
  if (config.data?.whatsapp && !done)
    return (
      <Form
        submit="Set new password"
        action={async (d) => {
          await api("/auth/reset-whatsapp", "POST", d);
          setDone(true);
        }}
      >
        <Field label="Phone number" name="phone" type="tel" />
        <WhatsAppCode />
        <Field label="New password" name="password" type="password" minLength={8} />
      </Form>
    );
  return done ? (
    <p role="status">Password changed. Sign in with it now.</p>
  ) : (
    <>
      <p className="text-sm">Ask your school office or LearnUp support for a reset code.</p>
      <Form
        submit="Set new password"
        action={async (d) => {
          await api("/auth/reset", "POST", d);
          setDone(true);
        }}
      >
        <Field label="Phone number" name="phone" type="tel" />
        <Field label="Reset code" name="code" />
        <Field label="New password" name="password" type="password" minLength={8} />
      </Form>
    </>
  );
}

export function AccountTools() {
  const { data, load } = useLoad<any[]>("/support/mine");
  const [msg, setMsg] = useState("");
  return (
    <>
      <h2 className="text-xl font-semibold">Change password</h2>
      <Form
        submit="Change password"
        action={async (d) => {
          await api("/auth/password", "POST", d);
          setMsg("Password changed.");
        }}
      >
        <Field label="Current password" name="current" type="password" />
        <Field label="New password" name="password" type="password" minLength={8} />
      </Form>
      {msg && <p role="status">{msg}</p>}
      <h2 className="text-xl font-semibold">Get help</h2>
      <Form
        submit="Send to support"
        action={async (d) => {
          await api("/support", "POST", d);
          await load();
        }}
      >
        <Field label="Subject" name="subject" />
        <Field label="What happened?" name="message" />
      </Form>
      {data?.map((t) => (
        <div key={t._id} className="card">
          {t.subject}: {t.reply ?? "Waiting for a reply"}
        </div>
      ))}
    </>
  );
}

export function Platform() {
  const { data, error, load } = useLoad<any>("/platform/overview");
  const [code, setCode] = useState("");
  const [invite, setInvite] = useState<{ code: string; phone: string }>();
  if (!data) return <State data={data} error={error} retry={load} />;
  return (
    <>
      <h2 className="text-xl font-semibold">Platform overview</h2>
      <Form submit="Invite a school" action={async (d) => setInvite(await api("/platform/school-codes", "POST", d))}>
        <p className="text-sm">
          Confirm who you are dealing with first. The code works once, only for this number, for 14 days.
        </p>
        <Field label="School administrator’s phone number" name="phone" type="tel" />
      </Form>
      {invite && (
        <p role="status" className="toast">
          Code for {invite.phone}: <b data-testid="school-code">{invite.code}</b>
        </p>
      )}
      <p>
        {Object.entries(data.counts)
          .map(([k, v]) => `${v} ${k}`)
          .join(", ")}
      </p>
      <Form
        submit="Update school"
        action={async (d) => {
          await api("/platform/schools", "POST", clean(d));
          await load();
        }}
      >
        <label className="block text-sm">
          School
          <select className="input" name="schoolId">
            {data.schools.map((s: any) => (
              <option key={s._id} value={s._id}>
                {s.name} ({s.status}
                {s.plan && `, ${s.plan} to ${s.paidUntil ?? "?"}`})
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm">
          Status
          <select className="input" name="status">
            <option value="">No change</option>
            <option value="verified">Verified</option>
            <option value="suspended">Suspended</option>
          </select>
        </label>
        <Field label="Plan name" name="plan" required={false} />
        <Field label="Student limit" name="studentLimit" type="number" required={false} />
        <Field label="Paid until" name="paidUntil" type="date" required={false} />
      </Form>
      <Form
        submit="Apply to user"
        action={async (d) => {
          const r = await api("/platform/users", "POST", d);
          setCode(r.code ?? "");
        }}
      >
        <Field label="User’s phone number" name="phone" type="tel" />
        <label className="block text-sm">
          Action
          <select className="input" name="action">
            <option value="reset">Create reset code</option>
            <option value="disable">Disable account</option>
            <option value="enable">Enable account</option>
          </select>
        </label>
      </Form>
      {code && (
        <p role="status">
          Reset code (valid for 30 minutes): <b>{code}</b>
        </p>
      )}
      {data.tickets.map((t: any) => (
        <div key={t._id} className="card">
          <b>{t.subject}</b> from {t.userId.name}, {t.userId.phone}: {t.message}
          <Form
            submit="Reply and close"
            action={async (d) => {
              await api(`/platform/support/${t._id}`, "POST", d);
              await load();
            }}
          >
            <Field label="Reply" name="reply" />
          </Form>
        </div>
      ))}
      <Form
        submit="Change alert wording"
        action={async (d) => {
          await api("/platform/templates", "PUT", d);
        }}
      >
        <label className="block text-sm">
          Alert
          <select className="input" name="title">
            {[
              "Attendance",
              "New result",
              "New school fee",
              "Fee overdue",
              "Payment recorded",
              "Application update",
              "Transport",
              "Exam scheduled",
            ].map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        <Field label="New heading" name="heading" />
        <Field label="Message (keep {message} where the details go)" name="body" defaultValue="{message}" />
      </Form>
      <SupportView schools={data.schools} />
      <details>
        <summary>Recent activity</summary>
        {data.audit.map((a: any) => (
          <p key={a._id} className="text-sm">
            {a.createdAt.slice(0, 16)} {a.actorId?.name}: {a.action}
          </p>
        ))}
      </details>
    </>
  );
}

export function PushSettings() {
  const { data, load } = useLoad<any>("/push");
  const [msg, setMsg] = useState("");
  if (!data?.key || native || !("PushManager" in window)) return null;
  const enable = async () => {
    try {
      if ((await Notification.requestPermission()) !== "granted")
        return setMsg("Allow notifications in your browser settings first.");
      const raw = atob(data.key.replace(/-/g, "+").replace(/_/g, "/"));
      await navigator.serviceWorker.register("/sw.js");
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: Uint8Array.from(raw, (c) => c.charCodeAt(0)),
      });
      await api("/push", "POST", sub.toJSON());
      localStorage.setItem("push", "1");
      setMsg("Alerts are on for this device.");
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  return (
    <>
      <h2 className="text-xl font-semibold">Phone alerts</h2>
      <button className="btn" onClick={enable}>
        Turn on alerts on this device
      </button>
      {msg && <p role="status">{msg}</p>}
      <div className="card">
        {data.categories.map((c: string) => (
          <label key={c} className="flex min-h-11 items-center gap-2">
            <input
              type="checkbox"
              checked={!data.muted.includes(c)}
              onChange={(e) =>
                api("/push/muted", "PUT", {
                  muted: e.target.checked ? data.muted.filter((x: string) => x !== c) : [...data.muted, c],
                }).then(load, (x) => alert(x.message))
              }
            />
            {c} alerts
          </label>
        ))}
      </div>
    </>
  );
}

function SupportView({ schools }: { schools: any[] }) {
  const [rows, setRows] = useState<any[]>();
  return (
    <>
      <Form
        submit="View students (with school’s permission)"
        action={async (d) => {
          setRows(undefined);
          setRows(await api(`/platform/schools/${d.sid}/students`));
        }}
      >
        <label className="block text-sm">
          School
          <select className="input" name="sid">
            {schools.map((s) => (
              <option key={s._id} value={s._id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
      </Form>
      {rows?.map((r) => (
        <p key={r._id} className="text-sm">
          {r.studentId.fullName}, {r.studentId.learnupId}, {r.className}
        </p>
      ))}
    </>
  );
}
