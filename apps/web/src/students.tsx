import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { photo } from "./extras";
import { api, native } from "./api";
import { Exams, Timetable } from "./academics";
import { Field, Form, State, useLoad, Auto } from "./ui";

const SITE = import.meta.env.VITE_PUBLIC_URL ?? location.origin;

function Card({ data }: { data: any }) {
  const [qr, setQr] = useState("");
  useEffect(() => {
    QRCode.toDataURL(`${SITE}/verify/${data.student.verifyToken}`, { margin: 1 }).then(setQr);
  }, [data.student.verifyToken]);
  return (
    <>
      <div className="card border-t-8 border-navy">
        {data.enrolment?.schoolId.logo && (
          <img
            src={photo(data.enrolment.schoolId.logo)}
            alt="School logo"
            className="float-right h-14 w-14 rounded-xl object-cover"
          />
        )}
        <h2 className="text-lg font-bold">{data.student.fullName}</h2>
        <p>{data.student.learnupId}</p>
        <p className="text-sm">
          {data.enrolment ? `${data.enrolment.schoolId.name}, ${data.enrolment.className}` : "Not currently enrolled"}
        </p>
        {qr && <img src={qr} alt="QR code to verify this student card" className="mt-2 w-32" />}
      </div>
      {data.reports.map((r: any) => (
        <div key={r.school + r.term} className="card text-sm">
          <h3 className="font-semibold">
            {r.school}, {r.term}
          </h3>
          {r.subjects.map((s: any) => (
            <p key={s.subject}>
              {s.subject}: {s.percent}% {s.grade}
            </p>
          ))}
          {r.remark && <p>Teacher’s remark: {r.remark}</p>}
        </div>
      ))}
      {!native && (
        <button className="underline" onClick={() => window.print()}>
          Print card and reports
        </button>
      )}
    </>
  );
}

export function StudentTools({ id }: { id: string }) {
  const [data, setData] = useState<any>(),
    [code, setCode] = useState("");
  const fail = (e: Error) => alert(e.message);
  return (
    <div>
      {!data && <Auto run={() => api(`/me/children/${id}/card`).then(setData, fail)} />}
      {data && <Card data={data} />}
      <button
        className="block underline"
        onClick={() => api(`/me/children/${id}/activation`, "POST").then((r) => setCode(r.code), fail)}
      >
        Create student login code
      </button>
      {code && (
        <p role="status">
          Code: <b>{code}</b>. It works once, within 24 hours, with the child’s LearnUp ID.
        </p>
      )}
    </div>
  );
}

export function Activate({ done }: { done: unknown }) {
  const [open, setOpen] = useState(false),
    [ok, setOk] = useState(false);
  if (!open)
    return (
      <button className="block underline" onClick={() => setOpen(true)}>
        Activate a student login
      </button>
    );
  return ok ? (
    <p role="status">Login ready. Sign in above with the LearnUp ID and new password.</p>
  ) : (
    <Form
      submit="Activate"
      action={async (d) => {
        await api("/public/activate", "POST", d);
        setOk(true);
      }}
    >
      <Field label="LearnUp ID" name="learnupId" />
      <Field label="Code from your parent" name="code" />
      <Field label="Choose a password" name="password" type="password" minLength={8} />
    </Form>
  );
}

export function StudentHome({ signOut }: { signOut: () => void }) {
  const { data, error, load } = useLoad<any>("/student/me");
  return (
    <main className="mx-auto max-w-xl space-y-4 p-4">
      <State data={data} error={error} retry={load} />
      {data && (
        <>
          <Card data={data} />
          <h2 className="text-xl font-semibold">Timetable</h2>
          <Timetable slots={data.timetable} />
          <h2 className="text-xl font-semibold">Exams</h2>
          <Exams list={data.exams} />
          <h2 className="text-xl font-semibold">Coming up</h2>
          {data.events.length === 0 && <p>No upcoming dates.</p>}
          {data.events.map((e: any) => (
            <p key={e._id}>
              {e.start}: {e.title}
            </p>
          ))}
          <h2 className="text-xl font-semibold">Attendance</h2>
          {data.attendance.length === 0 && <p>None recorded yet.</p>}
          {data.attendance.map((a: any) => (
            <p key={a.date} className="text-sm">
              {a.date}: {a.status.replace("_", " ")}
            </p>
          ))}
        </>
      )}
      <button className="btn" onClick={signOut}>
        Sign out
      </button>
    </main>
  );
}

export function Verify({ token }: { token: string }) {
  const { data, error, load } = useLoad<any>(`/public/verify/${token}`);
  return (
    <main className="mx-auto max-w-sm space-y-3 p-4">
      <h1 className="text-2xl font-bold">Student card check</h1>
      <State data={data} error={error} retry={load} />
      {data && (
        <div className="card">
          <b>{data.name}</b>
          <p>{data.learnupId}</p>
          <p>{data.school ? `Currently enrolled at ${data.school}` : "Not currently enrolled"}</p>
        </div>
      )}
    </main>
  );
}
