import { useState } from "react";
import { useParams } from "react-router-dom";
import QRCode from "qrcode";
import { api, native } from "./api";
import { shareFile } from "./admissions";
import { ImagePick, photo } from "./extras";
import { csvLink } from "./roster";
import { Field, Form, State, useLoad } from "./ui";

export function ResetPassword({ id }: { id: string }) {
  const [out, setOut] = useState<{ code: string; name: string }>();
  return (
    <>
      <Form
        submit="Reset a password"
        action={async (d) => {
          setOut(undefined);
          setOut(await api(`/schools/${id}/reset-code`, "POST", d));
        }}
      >
        <p className="text-sm">Check who is asking before you give them a code.</p>
        <Field label="Their phone number or LearnUp ID" name="phone" />
      </Form>
      {out && (
        <p role="status" className="toast">
          Code for {out.name}: {out.code}. Valid 30 minutes, used under “Forgot your password?”.
        </p>
      )}
    </>
  );
}

export function Exports() {
  const { id } = useParams(),
    [error, setError] = useState("");
  async function save(kind: string) {
    try {
      setError("");
      const href = csvLink(await api<string[][]>(`/schools/${id}/export/${kind}`));
      if (native)
        return shareFile(
          new Blob([decodeURIComponent(href.slice(href.indexOf(",") + 1))], { type: "text/csv" }),
          "text/csv",
        );
      Object.assign(document.createElement("a"), { href, download: `${kind}.csv` }).click();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <>
      <h1>Exports</h1>
      <p>Spreadsheets for the office. Keep them somewhere private.</p>
      {error && <p role="alert">{error}</p>}
      <div className="grid grid-cols-2 gap-3">
        {["fees", "payments", "attendance", "results"].map((k) => (
          <button key={k} className="tile capitalize" onClick={() => save(k)}>
            {k}
          </button>
        ))}
      </div>
    </>
  );
}

export function Branding() {
  const { id } = useParams();
  const { data, error, load } = useLoad<any[]>("/schools/mine");
  const school = data?.find((m) => m.schoolId._id === id)?.schoolId;
  if (!school) return <State data={data} error={error} retry={load} />;
  return (
    <>
      <h1>School logo</h1>
      <div className="card space-y-3 text-center">
        {school.logo ? (
          <img
            src={photo(school.logo)}
            alt={`${school.name} logo`}
            className="mx-auto h-32 w-32 rounded-3xl object-cover"
          />
        ) : (
          <span className="monogram mx-auto !h-32 !w-32 !text-5xl">{school.name[0]}</span>
        )}
        <p className="text-sm text-slate-500">
          Shown on your dashboard, school page, ID cards and report cards. A square picture works best. Parents see it
          once your school is verified.
        </p>
        <ImagePick label="Choose a logo" path={`/schools/${id}/logo`} />
        <button className="btn" onClick={load}>
          Show the new logo
        </button>
      </div>
    </>
  );
}

export function Invitations({ done }: { done: () => void }) {
  const { data, load } = useLoad<any[]>("/schools/invitations/mine");
  const answer = (i: string, a: string) =>
    api(`/schools/invitations/${i}/${a}`, "POST").then(
      () => {
        load();
        done();
      },
      (e) => alert(e.message),
    );
  return (
    <>
      {data?.map((i) => (
        <div key={i._id} className="card !border-amber">
          <p>
            <b>{i.schoolId.name}</b> invited you to join as {i.role.replace("_", " ")}.
          </p>
          <button className="btn mr-3 mt-2" onClick={() => answer(i._id, "accept")}>
            Accept
          </button>
          <button className="underline" onClick={() => answer(i._id, "decline")}>
            Decline
          </button>
        </div>
      ))}
    </>
  );
}

export function TwoStep() {
  const [setup, setSetup] = useState<{ secret: string; qr: string }>(),
    [msg, setMsg] = useState("");
  return (
    <>
      <h2 className="text-xl font-semibold">Two-step sign-in</h2>
      <p className="text-sm">Recommended for school and LearnUp administrators. Uses an authenticator app.</p>
      <button
        className="underline"
        onClick={() =>
          api("/auth/mfa/setup", "POST").then(
            async (r) => setSetup({ secret: r.secret, qr: await QRCode.toDataURL(r.uri) }),
            (e) => setMsg(e.message),
          )
        }
      >
        Set up
      </button>
      {setup && (
        <div className="card">
          <img src={setup.qr} alt="QR code for your authenticator app" className="w-40" />
          <p className="break-all text-sm">Or type this key: {setup.secret}</p>
        </div>
      )}
      <Form
        submit="Turn on two-step sign-in"
        action={async (d) => {
          await api("/auth/mfa/enable", "POST", d);
          setMsg("Two-step sign-in is on.");
        }}
      >
        <Field label="6-digit code" name="code" inputMode="numeric" />
      </Form>
      <Form
        submit="Turn off two-step sign-in"
        action={async (d) => {
          await api("/auth/mfa/disable", "POST", d);
          setMsg("Two-step sign-in is off.");
        }}
      >
        <Field label="Current 6-digit code" name="code" inputMode="numeric" />
      </Form>
      {msg && <p role="status">{msg}</p>}
    </>
  );
}

export function WhatsAppCode() {
  const { data } = useLoad<{ whatsapp: boolean }>("/auth/config");
  const [msg, setMsg] = useState("");
  if (!data?.whatsapp) return null;
  return (
    <>
      <button
        type="button"
        className="underline"
        onClick={(e) => {
          const phone = e.currentTarget.form!.phone.value;
          api("/auth/code", "POST", { phone }).then(
            () => setMsg("Code sent to your WhatsApp."),
            (x) => setMsg(x.message),
          );
        }}
      >
        Send code on WhatsApp
      </button>
      {msg && (
        <p role="status" className="text-sm">
          {msg}
        </p>
      )}
      <Field label="WhatsApp code" name="code" inputMode="numeric" />
    </>
  );
}
