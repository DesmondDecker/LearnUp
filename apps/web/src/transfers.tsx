import { useState } from "react";
import { api } from "./api";
import { Field, Form, State, useLoad } from "./ui";

export function Transfer({ child, done }: { child: any; done: () => void }) {
  const [schools, setSchools] = useState<any[]>();
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button className="block underline" onClick={() => setOpen(true)}>
        Transfer school
      </button>
    );
  return (
    <div className="mt-2 space-y-2">
      <Form
        submit="Search schools"
        action={async (d) => setSchools(await api(`/public/schools?${new URLSearchParams(d)}`))}
      >
        <Field label="New school name or town" name="q" />
      </Form>
      {schools?.length === 0 && <p>No verified schools match.</p>}
      {!!schools?.length && (
        <Form
          submit="Request transfer"
          action={async (d) => {
            await api("/transfers", "POST", { ...d, studentId: child.student._id });
            done();
          }}
        >
          <label className="block text-sm">
            New school
            <select className="input" name="toSchoolId">
              {schools.map((s) => (
                <option key={s._id} value={s._id}>
                  {s.name}, {s.town}
                </option>
              ))}
            </select>
          </label>
          <Field label="Class applying for" name="classSought" />
        </Form>
      )}
    </div>
  );
}

const Summary = ({ t }: { t: any }) => (
  <p>
    <b>{t.studentId.fullName}</b> ({t.studentId.learnupId}): {t.fromSchoolId.name} to {t.toSchoolId.name}. Status:{" "}
    {t.status}. {t.note}
  </p>
);

export function ParentTransfers() {
  const { data, error, load } = useLoad<any[]>("/transfers/mine");
  return (
    <>
      {!!data?.length && <h2 className="text-xl font-semibold">Transfers</h2>}
      {error && <State error={error} data={data} retry={load} />}
      {data?.map((t) => (
        <div key={t._id} className="card">
          <Summary t={t} />
          {["requested", "released"].includes(t.status) && (
            <button
              className="underline"
              onClick={() => api(`/transfers/${t._id}/cancel`, "POST").then(load, (e) => alert(e.message))}
            >
              Cancel transfer
            </button>
          )}
        </div>
      ))}
    </>
  );
}

export function SchoolTransfers({ id }: { id: string }) {
  const { data, error, load } = useLoad<any[]>(`/schools/${id}/transfers`);
  return (
    <>
      <h2 className="text-xl font-semibold">Transfers</h2>
      <State data={data} error={error} retry={load} />
      {data?.length === 0 && <p>No transfers.</p>}
      {data?.map((t) => {
        const step =
          !t.incoming && t.status === "requested"
            ? "release"
            : t.incoming && t.status === "released"
              ? "decision"
              : null;
        return (
          <div key={t._id} className="card space-y-2">
            <Summary t={t} />
            {t.records && (
              <details>
                <summary>Records from {t.records.source}</summary>
                {t.records.enrolments.map((e: any, i: number) => (
                  <p key={i}>Class: {e.className}</p>
                ))}
                {t.records.results.map((r: any, i: number) => (
                  <p key={i}>
                    {r.subject}, {r.title} ({r.term}): {r.score}/{r.maxScore}
                  </p>
                ))}
                {t.records.attendance.map((a: any) => (
                  <p key={a.date}>
                    {a.date}: {a.status.replace("_", " ")}
                  </p>
                ))}
              </details>
            )}
            {step && (
              <Form
                submit={step === "release" ? "Send answer" : "Save decision"}
                action={async (d) => {
                  await api(`/schools/${id}/transfers/${t._id}/${step}`, "POST", d);
                  await load();
                }}
              >
                <label className="block text-sm">
                  {step === "release" ? "Release records?" : "Accept this child?"}
                  <select className="input" name="approve">
                    <option value="no">No</option>
                    <option value="yes">Yes</option>
                  </select>
                </label>
                <label className="block text-sm">
                  Note to parent
                  <input className="input" name="note" />
                </label>
                {step === "decision" && (
                  <label className="block text-sm">
                    Admission number (optional)
                    <input className="input" name="admissionNumber" />
                  </label>
                )}
              </Form>
            )}
          </div>
        );
      })}
    </>
  );
}
