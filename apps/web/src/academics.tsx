import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { sendOrKeep } from "./queue";
import { BulkResults, Promote } from "./roster";
import { api } from "./api";
import { Field, Form, State, useLoad, Auto } from "./ui";

const Select = ({
  label,
  name,
  options,
  required = true,
}: {
  label: string;
  name: string;
  options: [string, string][];
  required?: boolean;
}) => (
  <label className="block text-sm">
    {label}
    <select className="input" name={name} required={required}>
      <option value="">Choose</option>
      {options.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </select>
  </label>
);
const STATUSES: [string, string][] = [
  ["present", "Present"],
  ["absent", "Absent"],
  ["late", "Late"],
  ["excused", "Excused"],
  ["early_departure", "Left early"],
];

export function Classes() {
  const { id } = useParams();
  const { data, error, load } = useLoad<any>(`/schools/${id}/classes`);
  const save = async (path: string, method: string, body: unknown) => {
    await api(`/schools/${id}/${path}`, method, body);
    await load();
  };
  return (
    <>
      <h1 className="text-2xl font-bold">Classes</h1>
      <State data={data} error={error} retry={load} />
      {data?.classes.length === 0 && <p>No classes yet.</p>}
      {data?.classes.map((c: any) => (
        <Link key={c._id} className="card block" to={c._id}>
          {c.name}, {c.year}
        </Link>
      ))}
      {data?.lead && (
        <>
          <Form submit="Create class" action={(d) => save("classes", "POST", d)}>
            <Field label="Class name" name="name" />
            <Field label="Stream (optional, such as B)" name="stream" required={false} />
            <Field label="Academic year" name="year" placeholder="2026/2027" />
          </Form>
          {data.classes.length > 0 && (
            <Form
              submit="Save assignment"
              action={({ classId, ...d }) =>
                save(`classes/${classId}/setup`, "POST", Object.fromEntries(Object.entries(d).filter(([, v]) => v)))
              }
            >
              <Select
                label="Class"
                name="classId"
                options={data.classes.map((c: any) => [c._id, `${c.name}, ${c.year}`])}
              />
              <Select
                label="Place student"
                name="studentId"
                required={false}
                options={data.unplaced.map((e: any) => [e.studentId._id, e.studentId.fullName])}
              />
              <Select
                label="Teacher"
                name="teacherId"
                required={false}
                options={data.teachers.map((t: any) => [t.userId._id, t.userId.name])}
              />
              <Field label="Subject (leave empty to set the class teacher)" name="subject" required={false} />
            </Form>
          )}
          <Form submit="Add term" action={(d) => save("terms", "POST", d)}>
            <Field label="Academic year" name="year" placeholder="2026/2027" />
            <Field label="Term name" name="name" />
            <Field label="Starts" name="start" type="date" />
            <Field label="Ends" name="end" type="date" />
          </Form>
          <Form
            submit="Save grading"
            action={(d) =>
              save("grading", "PUT", {
                bands: d.bands.split(",").map((b) => {
                  const [grade, min] = b.split(":");
                  return { grade: grade?.trim(), min };
                }),
              })
            }
          >
            <Field label="Grades and lowest percentage for each" name="bands" placeholder="A:75, B:60, C:50, F:0" />
          </Form>
        </>
      )}
    </>
  );
}

export function ClassPage() {
  const { id, classId } = useParams();
  const { data, error, load } = useLoad<any>(`/schools/${id}/classes/${classId}`);
  const [msg, setMsg] = useState("");
  if (!data) return <State data={data} error={error} retry={load} />;
  const { students, class: c } = data,
    base = `/schools/${id}/classes/${classId}`;
  return (
    <>
      <h1 className="text-2xl font-bold">
        {c.name}, {c.year}
      </h1>
      {students.length === 0 ? (
        <p>No students placed in this class yet.</p>
      ) : (
        <>
          <h2 className="text-xl font-semibold">Attendance</h2>
          <Form
            submit="Save attendance"
            action={async ({ date, ...marks }) => {
              setMsg("");
              setMsg(
                await sendOrKeep(`${base}/attendance`, {
                  date,
                  marks: Object.entries(marks).map(([studentId, status]) => ({ studentId, status })),
                } as any),
              );
            }}
          >
            <Field label="Date" name="date" type="date" />
            {students.map((e: any) => (
              <Select key={e._id} label={e.studentId.fullName} name={e.studentId._id} options={STATUSES} />
            ))}
          </Form>
          {msg && <p role="status">{msg}</p>}
          {c.subjects.length > 0 && (
            <>
              <h2 className="text-xl font-semibold">Enter results</h2>
              <Form
                submit="Submit results"
                action={async ({ subject, term, title, maxScore, ...s }) => {
                  await api(`${base}/assessments`, "POST", {
                    subject,
                    term,
                    title,
                    maxScore,
                    scores: Object.entries(s)
                      .filter(([, v]) => v !== "")
                      .map(([studentId, score]) => ({ studentId, score })),
                  });
                  await load();
                }}
              >
                <Select label="Subject" name="subject" options={c.subjects.map((s: any) => [s.name, s.name])} />
                {data.terms.length ? (
                  <Select label="Term" name="term" options={data.terms.map((t: any) => [t.name, t.name])} />
                ) : (
                  <Field label="Term" name="term" />
                )}
                <Field label="Assessment name" name="title" />
                <Field label="Marked out of" name="maxScore" type="number" />
                {students.map((e: any) => (
                  <Field
                    key={e._id}
                    label={e.studentId.fullName}
                    name={e.studentId._id}
                    type="number"
                    step="any"
                    required={false}
                  />
                ))}
              </Form>
            </>
          )}
        </>
      )}
      {data.canRemark && students.length > 0 && (
        <Form
          submit="Save remark"
          action={async (d) => {
            await api(`${base}/remarks`, "PUT", d);
          }}
        >
          <Select
            label="Student"
            name="studentId"
            options={students.map((e: any) => [e.studentId._id, e.studentId.fullName])}
          />
          <Field label="Term" name="term" />
          <Field label="Report card remark" name="text" />
        </Form>
      )}
      <h2 className="text-xl font-semibold">Timetable</h2>
      <Timetable
        slots={c.timetable}
        remove={
          data.lead ? (s) => api(`${base}/timetable/${s}`, "DELETE").then(load, (e) => alert(e.message)) : undefined
        }
      />
      {data.lead && (
        <Form
          submit="Add lesson"
          action={async (d) => {
            await api(`${base}/timetable`, "POST", d);
            await load();
          }}
        >
          <Select
            label="Day"
            name="day"
            options={["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((d) => [d, d])}
          />
          <Field label="Start time" name="start" type="time" />
          <Field label="Subject" name="subject" />
        </Form>
      )}
      {students.length > 0 && c.subjects.length > 0 && (
        <BulkResults
          base={base}
          students={students}
          subjects={c.subjects.map((s: any) => s.name)}
          terms={data.terms}
          done={load}
        />
      )}
      {data.lead && (
        <Link className="underline" to="report-cards">
          Print class report cards
        </Link>
      )}
      {data.lead && <Promote id={id!} classId={classId!} students={students} done={load} />}
      <h2 className="text-xl font-semibold">Exams</h2>
      <Exams
        list={c.exams}
        remove={data.lead ? (x) => api(`${base}/exams/${x}`, "DELETE").then(load, (e) => alert(e.message)) : undefined}
      />
      {data.lead && (
        <Form
          submit="Schedule exam"
          action={async (d) => {
            await api(`${base}/exams`, "POST", d);
            await load();
          }}
        >
          <Field label="Exam subject" name="subject" />
          <Field label="Exam date" name="date" type="date" />
          <Field label="Time" name="start" type="time" />
          <Field label="Room" name="venue" />
        </Form>
      )}
      {data.assessments.map((a: any) => (
        <div key={a._id} className="card">
          {a.subject}: {a.title}, {a.term}. {a.published ? "Published" : "Not published"}
          {data.lead && !a.published && (
            <button
              className="btn mt-2 block"
              onClick={() =>
                api(`/schools/${id}/assessments/${a._id}/publish`, "POST").then(load, (e) => alert(e.message))
              }
            >
              Publish to parents
            </button>
          )}
          {data.lead && (
            <button
              className="underline"
              onClick={() =>
                confirm("Withdraw these results? They must be entered again.") &&
                api(`/schools/${id}/assessments/${a._id}`, "DELETE").then(load, (e) => alert(e.message))
              }
            >
              Withdraw to correct
            </button>
          )}
        </div>
      ))}
    </>
  );
}

export function Record({ id }: { id: string }) {
  const [data, setData] = useState<any>(),
    [error, setError] = useState("");
  return (
    <div>
      {!data && <Auto run={() => api(`/me/children/${id}/record`).then(setData, (e) => setError(e.message))} />}
      {error && <p role="alert">{error}</p>}
      {data && (
        <>
          <h3 className="mt-2 font-semibold">Results</h3>
          {data.results.length === 0 && <p>No results published yet.</p>}
          {data.results.map((r: any, i: number) => (
            <p key={i} className="text-sm">
              {r.subject}, {r.title} ({r.term}): {r.score}/{r.maxScore} {r.grade}
            </p>
          ))}
          <h3 className="mt-2 font-semibold">Attendance</h3>
          {data.attendance.length === 0 && <p>No attendance recorded yet.</p>}
          {data.attendance.map((a: any) => (
            <p key={a.date} className="text-sm">
              {a.date}: {a.status.replace("_", " ")}
            </p>
          ))}
        </>
      )}
    </div>
  );
}

export function Timetable({ slots, remove }: { slots: any[]; remove?: (id: string) => void }) {
  const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  if (!slots.length) return <p className="text-sm">No timetable yet.</p>;
  return (
    <>
      {[...slots]
        .sort((a, b) => days.indexOf(a.day) - days.indexOf(b.day) || a.start.localeCompare(b.start))
        .map((s) => (
          <p key={s._id} className="text-sm">
            {s.day} {s.start}: {s.subject}{" "}
            {remove && (
              <button className="underline" onClick={() => remove(s._id)}>
                Remove
              </button>
            )}
          </p>
        ))}
    </>
  );
}

export function ChildClass({ id }: { id: string }) {
  const [data, setData] = useState<any>();
  return (
    <div>
      {!data && <Auto run={() => api(`/me/children/${id}/class`).then(setData, (e) => alert(e.message))} />}
      {data && (
        <>
          <Timetable slots={data.timetable} />
          <Exams list={data.exams} />
          {data.teachers.map((t: any, i: number) => (
            <a
              key={i}
              className="block underline"
              target="_blank"
              rel="noreferrer"
              href={`https://wa.me/${t.whatsapp.slice(1)}`}
            >
              Contact {t.name} on WhatsApp
            </a>
          ))}
        </>
      )}
    </div>
  );
}

export function Reports() {
  const { id } = useParams();
  const { data, error, load } = useLoad<any>(`/schools/${id}/reports`);
  return (
    <>
      <h1 className="text-2xl font-bold">School reports</h1>
      <State data={data} error={error} retry={load} />
      {data && (
        <div className="card">
          <h2 className="font-semibold">Attendance by month</h2>
          {data.trend.length === 0 && <p>Nothing yet.</p>}
          {data.trend.map((t: any) => (
            <label key={t._id} className="flex items-center gap-2 text-sm">
              {t._id}
              <progress className="flex-1" max={t.total} value={t.here} />
              {Math.round((t.here / t.total) * 100)}%
            </label>
          ))}
        </div>
      )}
      {data &&
        [
          ["Students by class", data.classes],
          ["Attendance, last 30 days", data.attendance],
          ["Applications", data.applications],
        ].map(([title, rows]: any) => (
          <div key={title} className="card">
            <h2 className="font-semibold">{title}</h2>
            {rows.length === 0 && <p>Nothing yet.</p>}
            {rows.map((r: any) => (
              <p key={r._id} className="flex justify-between text-sm">
                <span>{r._id.replace("_", " ")}</span>
                <span>{r.n}</span>
              </p>
            ))}
          </div>
        ))}
    </>
  );
}

export function Exams({ list, remove }: { list: any[]; remove?: (id: string) => void }) {
  if (!list.length) return <p className="text-sm">No exams scheduled.</p>;
  return (
    <>
      {[...list]
        .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start))
        .map((e) => (
          <p key={e._id} className="text-sm">
            {e.date} {e.start}: {e.subject}, {e.venue}{" "}
            {remove && (
              <button className="underline" onClick={() => remove(e._id)}>
                Remove
              </button>
            )}
          </p>
        ))}
    </>
  );
}
