import { useParams } from "react-router-dom";
import { useState } from "react";
import { ResetPassword } from "./office";
import { Import } from "./roster";
import { Pager } from "./more";
import { api } from "./api";
import { Field, Form, State, useLoad } from "./ui";

const le = (c: number) => `Le ${(c / 100).toFixed(2)}`;

export function Students() {
  const { id } = useParams(),
    base = `/schools/${id}/students`;
  const [page, setPage] = useState(1);
  const { data, error, load } = useLoad<any[]>(`${base}?page=${page}`);
  return (
    <>
      <h1 className="text-2xl font-bold">Students</h1>
      <State data={data} error={error} retry={load} />
      <Import id={id!} done={load} />
      <ResetPassword id={id!} />
      {data?.length === 0 && <p>No enrolled students.</p>}
      {data?.map((e) => (
        <details key={e._id} className="card">
          <summary>
            {e.studentId.fullName}, {e.className}, {e.studentId.learnupId}
          </summary>
          <Form
            submit="Correct details"
            action={async (d) => {
              await api(`${base}/${e.studentId._id}`, "PATCH", d);
              await load();
            }}
          >
            <Field label="Full name" name="fullName" defaultValue={e.studentId.fullName} />
            <Field label="Date of birth" name="dateOfBirth" type="date" defaultValue={e.studentId.dateOfBirth} />
            <Field label="Reason for change" name="reason" />
          </Form>
          <Form
            submit="Withdraw from school"
            action={async (d) => {
              await api(`${base}/${e.studentId._id}/withdraw`, "POST", d);
              await load();
            }}
          >
            <Field label="Reason for leaving" name="reason" />
          </Form>
        </details>
      ))}
      <Pager page={page} set={setPage} more={data?.length === 50} />
    </>
  );
}

export function Sales() {
  const { data, error, load } = useLoad<any[]>("/platform/sales");
  return (
    <>
      <h2 className="text-xl font-semibold">Shop sales</h2>
      <State data={data} error={error} retry={load} />
      {data?.length === 0 && <p>No completed orders yet.</p>}
      {data?.map((r, i) => (
        <p key={i} className="text-sm">
          {r.name}
          {r.supplier && ` (${r.supplier})`}: {r.units} sold, {le(r.sales)}, commission {le(r.commission)}
        </p>
      ))}
    </>
  );
}
