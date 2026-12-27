import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { photo } from "./extras";
import { api } from "./api";
import { Field, Form, State, useLoad } from "./ui";

const HEADERS = ["fullName", "dateOfBirth", "gender", "className", "admissionNumber"];

// Reads CSV as saved by Excel or Google Sheets, including quoted commas.
export function parseCsv(text: string) {
  const rows: string[][] = [[""]];
  let quoted = false;
  const t = text.replace(/^\uFEFF/, "").replace(/\r/g, "");
  for (let i = 0; i < t.length; i++) {
    const c = t[i],
      row = rows[rows.length - 1];
    if (quoted && c === '"' && t[i + 1] === '"') {
      row[row.length - 1] += '"';
      i++;
    } else if (c === '"') quoted = !quoted;
    else if (c === "," && !quoted) row.push("");
    else if (c === "\n" && !quoted) rows.push([""]);
    else row[row.length - 1] += c;
  }
  const [head, ...body] = rows.filter((r) => r.some((v) => v.trim()));
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? "").trim()])));
}
// A leading =, +, - or @ would run as a formula when the file is opened.
const cell = (v: string) =>
  `"${String(v)
    .replace(/^([=+\-@])/, "'$1")
    .replace(/"/g, '""')}"`;
export const csvLink = (rows: string[][]) =>
  "data:text/csv;charset=utf-8," + encodeURIComponent(rows.map((r) => r.map(cell).join(",")).join("\n"));

export function Import({ id, done }: { id: string; done: () => void }) {
  const [result, setResult] = useState<any>(),
    [msg, setMsg] = useState("");
  async function upload(file: File) {
    setResult(undefined);
    setMsg("Importing…");
    try {
      const rows = parseCsv(await file.text()),
        all = { created: [] as any[], failed: [] as any[] };
      for (let i = 0; i < rows.length; i += 200) {
        const r = await api(`/schools/${id}/import`, "POST", { rows: rows.slice(i, i + 200) });
        all.created.push(...r.created);
        all.failed.push(...r.failed.map((f: any) => ({ ...f, line: f.line + i })));
        setResult({ ...all });
      }
      setMsg("");
      done();
    } catch (e) {
      setMsg((e as Error).message);
    }
  }
  return (
    <details className="card">
      <summary>Import students from a spreadsheet</summary>
      <p className="text-sm">Save your sheet as CSV. Dates as 2019-03-25, gender as female or male.</p>
      <a className="underline" download="students-template.csv" href={csvLink([HEADERS])}>
        Download template
      </a>
      <label className="block text-sm font-medium">
        CSV file
        <input
          type="file"
          accept=".csv,text/csv"
          className="block"
          onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])}
        />
      </label>
      {msg && <p role="status">{msg}</p>}
      {result && (
        <>
          <p role="status">
            {result.created.length} added, {result.failed.length} skipped
          </p>
          {result.failed.map((f: any) => (
            <p key={f.line} className="text-sm">
              Line {f.line}: {f.reason}
            </p>
          ))}
          {result.created.length > 0 && (
            <>
              <a
                className="underline"
                download="parent-codes.csv"
                href={csvLink([
                  ["Name", "Class", "LearnUp ID", "Parent code"],
                  ...result.created.map((c: any) => [c.fullName, c.className, c.learnupId, c.code]),
                ])}
              >
                Download parent codes now
              </a>
              <p className="text-sm">The codes are shown only this once.</p>
            </>
          )}
        </>
      )}
    </details>
  );
}

export function Claim({ done }: { done: () => void }) {
  return (
    <Form
      submit="Add my child with a school code"
      action={async (d) => {
        await api("/me/claim", "POST", d);
        done();
      }}
    >
      <Field label="LearnUp ID" name="learnupId" />
      <Field label="School code" name="code" />
      <Field label="Child’s date of birth" name="dateOfBirth" type="date" />
      <Field label="Your relationship" name="relationship" />
    </Form>
  );
}

export function Promote({
  id,
  classId,
  students,
  done,
}: {
  id: string;
  classId: string;
  students: any[];
  done: () => void;
}) {
  const { data } = useLoad<any>(`/schools/${id}/classes`);
  if (!students.length) return null;
  return (
    <Form
      submit="End of year: promote class"
      action={async (d, f) => {
        if (!confirm("Move this class now?")) throw new Error("Cancelled");
        await api(`/schools/${id}/classes/${classId}/promote`, "POST", { to: d.to, repeat: f.getAll("repeat") });
        done();
      }}
    >
      <label className="block text-sm">
        Move to
        <select className="input" name="to" required>
          <option value="">Choose</option>
          {data?.classes
            .filter((c: any) => c._id !== classId)
            .map((c: any) => (
              <option key={c._id} value={c._id}>
                {c.name}, {c.year}
              </option>
            ))}
          <option value="graduate">Graduate (leaving school)</option>
        </select>
      </label>
      <fieldset>
        <legend className="text-sm font-medium">Tick anyone who is repeating</legend>
        {students.map((e) => (
          <label key={e._id} className="flex min-h-10 items-center gap-2 text-sm">
            <input type="checkbox" name="repeat" value={e.studentId._id} />
            {e.studentId.fullName}
          </label>
        ))}
      </fieldset>
    </Form>
  );
}

export function BulkResults({
  base,
  students,
  subjects,
  terms,
  done,
}: {
  base: string;
  students: any[];
  subjects: string[];
  terms: any[];
  done: () => void;
}) {
  return (
    <Form
      submit="Enter results for all subjects"
      action={async (d, f) => {
        for (const subject of subjects) {
          const scores = students
            .map((e) => ({ studentId: e.studentId._id, score: String(f.get(`${subject}|${e.studentId._id}`) ?? "") }))
            .filter((s) => s.score !== "");
          if (scores.length)
            try {
              await api(`${base}/assessments`, "POST", {
                subject,
                term: d.term,
                title: d.title,
                maxScore: d.maxScore,
                scores,
              });
            } catch (x) {
              done();
              throw new Error(`${subject}: ${(x as Error).message}. Subjects listed before it were saved.`);
            }
        }
        done();
      }}
    >
      {terms.length ? (
        <label className="block text-sm">
          Term
          <select className="input" name="term">
            {terms.map((t) => (
              <option key={t.name}>{t.name}</option>
            ))}
          </select>
        </label>
      ) : (
        <Field label="Term" name="term" />
      )}
      <Field label="Assessment name" name="title" />
      <Field label="Marked out of" name="maxScore" type="number" />
      <div className="overflow-x-auto">
        <table className="text-sm">
          <thead>
            <tr>
              <th className="text-left">Student</th>
              {subjects.map((s) => (
                <th key={s} className="px-1">
                  {s}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {students.map((e) => (
              <tr key={e._id}>
                <td className="pr-2">{e.studentId.fullName}</td>
                {subjects.map((s) => (
                  <td key={s}>
                    <input
                      aria-label={`${s} for ${e.studentId.fullName}`}
                      name={`${s}|${e.studentId._id}`}
                      type="number"
                      min="0"
                      step="any"
                      className="input !w-20 !px-2"
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Form>
  );
}

export function ReportCards() {
  const { id, classId } = useParams();
  const { data, error, load } = useLoad<any[]>(`/schools/${id}/classes/${classId}/report-cards`);
  return (
    <>
      <h1>Class report cards</h1>
      <State data={data} error={error} retry={load} />
      <button className="btn w-full" onClick={() => window.print()}>
        Print all
      </button>
      {data?.map((c) => (
        <section key={c.student._id} className="card break-after-page">
          {c.logo && (
            <img src={photo(c.logo)} alt="School logo" className="float-right h-14 w-14 rounded-xl object-cover" />
          )}
          <h2 className="text-lg">{c.student.fullName}</h2>
          <p className="text-sm">
            {c.student.learnupId}, {c.className}
          </p>
          {c.reports.length === 0 && <p>No published results.</p>}
          {c.reports.map((r: any) => (
            <div key={r.term} className="mt-3">
              <h3 className="font-semibold">
                {r.school}, {r.term}
              </h3>
              {r.subjects.map((s: any) => (
                <p key={s.subject} className="flex justify-between text-sm">
                  <span>{s.subject}</span>
                  <span>
                    {s.percent}% {s.grade}
                  </span>
                </p>
              ))}
              {r.remark && <p className="text-sm">Remark: {r.remark}</p>}
            </div>
          ))}
        </section>
      ))}
      <Link className="underline" to={`/schools/${id}/classes/${classId}`}>
        Back to class
      </Link>
    </>
  );
}
