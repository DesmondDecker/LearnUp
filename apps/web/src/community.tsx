import { useState } from "react";
import { useParams } from "react-router-dom";
import { api } from "./api";
import { Field, Form, State, useLoad, Auto } from "./ui";

const le = (c: number) => `Le ${(c / 100).toFixed(2)}`;
const fail = (e: Error) => alert(e.message);

export function SchoolEvents() {
  const { id } = useParams(),
    base = `/schools/${id}/events`;
  const { data, error, load } = useLoad<any[]>(base);
  return (
    <>
      <h1 className="text-2xl font-bold">School calendar</h1>
      <State data={data} error={error} retry={load} />
      {data?.length === 0 && <p>No dates yet.</p>}
      {data?.map((e) => (
        <div key={e._id} className="card">
          {e.start}: {e.title}{" "}
          <button className="underline" onClick={() => api(`${base}/${e._id}`, "DELETE").then(load, fail)}>
            Cancel event
          </button>
        </div>
      ))}
      <Form
        submit="Add date"
        action={async (d) => {
          await api(base, "POST", Object.fromEntries(Object.entries(d).filter(([, v]) => v)));
          await load();
        }}
      >
        <Field label="Title" name="title" />
        <Field label="Date" name="start" type="date" />
        <label className="block text-sm">
          Type
          <select className="input" name="type">
            {["term", "exam", "holiday", "meeting", "sports", "cultural", "orientation", "deadline", "other"].map(
              (t) => (
                <option key={t}>{t}</option>
              ),
            )}
          </select>
        </label>
        <Field label="Details" name="details" required={false} />
      </Form>
    </>
  );
}

export function ChildEvents({ id }: { id: string }) {
  const [data, setData] = useState<any[]>();
  return (
    <div>
      {!data && <Auto run={() => api(`/me/children/${id}/events`).then(setData, fail)} />}
      {data?.length === 0 && <p>No upcoming dates.</p>}
      {data?.map((e) => (
        <p key={e._id} className="text-sm">
          {e.start}: {e.title}
          {e.details && `. ${e.details}`}
        </p>
      ))}
    </div>
  );
}

export function ChildTransport({ id }: { id: string }) {
  const [data, setData] = useState<any>();
  const load = () => api(`/me/children/${id}/transport`).then(setData, fail);
  return (
    <div>
      {!data && <Auto run={load} />}
      {data?.routes.length === 0 && <p>This school has no transport routes yet.</p>}
      {data?.routes.map((r: any) => {
        const s = data.subscriptions.find((x: any) => x.routeId === r._id);
        return (
          <div key={r._id} className="mt-2 text-sm">
            <b>{r.name}</b>: {r.pickup} to {r.dropoff}, {r.time}. {le(r.price)} a month, {r.seats - r.taken} seats left.
            {!s ? (
              <button
                className="ml-2 underline"
                onClick={() => api(`/me/children/${id}/transport`, "POST", { routeId: r._id }).then(load, fail)}
              >
                Apply
              </button>
            ) : (
              <>
                {" "}
                Status: {s.status}.{" "}
                <button
                  className="underline"
                  onClick={() => api(`/transport/${s._id}/cancel`, "POST").then(load, fail)}
                >
                  Cancel
                </button>
                {s.payments.map((p: any, i: number) => (
                  <p key={i}>
                    Paid {le(p.amount)} for {p.month}
                    {p.reversed && " (reversed)"}
                  </p>
                ))}
                {s.boarding.slice(-4).map((b: any, i: number) => (
                  <p key={i}>
                    {b.date}: {b.event.replace("_", " ")}
                  </p>
                ))}
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function SchoolTransport() {
  const { id } = useParams();
  const { data, error, load } = useLoad<any>(`/schools/${id}/transport`);
  const act = (sid: string, body: object) => api(`/schools/${id}/subscriptions/${sid}`, "POST", body).then(load);
  return (
    <>
      <h1 className="text-2xl font-bold">Transport</h1>
      <State data={data} error={error} retry={load} />
      {data?.routes.length === 0 && <p>No routes yet.</p>}
      {data?.routes.map((r: any) => (
        <div key={r._id} className="card space-y-2">
          <h2 className="font-semibold">
            {r.name} ({r.taken}/{r.seats} seats)
          </h2>
          {data.subscriptions
            .filter((s: any) => s.routeId === r._id)
            .map((s: any) => (
              <div key={s._id}>
                {s.studentId.fullName}. {s.parentId.name}, {s.parentId.phone}
                <div>
                  {(s.status === "applied" ? ["approve", "decline"] : ["picked_up", "dropped_off"]).map((a) => (
                    <button key={a} className="mr-3 underline" onClick={() => act(s._id, { action: a }).catch(fail)}>
                      {a.replace("_", " ")}
                    </button>
                  ))}
                </div>
                {s.payments.map((p: any) => (
                  <p key={p._id} className="text-sm">
                    {p.month}: {le(p.amount)}{" "}
                    {p.reversed ? (
                      `(reversed: ${p.reversed})`
                    ) : (
                      <button
                        className="underline"
                        onClick={() => {
                          const reason = prompt("Why is this payment being reversed?");
                          if (reason)
                            api(`/schools/${id}/subscriptions/${s._id}/payments/${p._id}/reverse`, "POST", {
                              reason,
                            }).then(load, fail);
                        }}
                      >
                        Reverse
                      </button>
                    )}
                  </p>
                ))}
                {s.status === "active" && (
                  <details>
                    <summary>Record payment</summary>
                    <Form submit="Save payment" action={(d) => act(s._id, { ...d, action: "payment" })}>
                      <Field label="Month" name="month" type="month" />
                      <Field label="Amount (Le)" name="amount" type="number" step="0.01" />
                    </Form>
                  </details>
                )}
              </div>
            ))}
        </div>
      ))}
      {data?.admin &&
        (data.providers.length === 0 ? (
          <p>To add a route, first add your transport provider under staff with the transport role.</p>
        ) : (
          <Form
            submit="Add route"
            action={async (d) => {
              await api(`/schools/${id}/routes`, "POST", d);
              await load();
            }}
          >
            <label className="block text-sm">
              Provider
              <select className="input" name="providerId">
                {data.providers.map((p: any) => (
                  <option key={p.userId._id} value={p.userId._id}>
                    {p.userId.name}
                  </option>
                ))}
              </select>
            </label>
            <Field label="Route name" name="name" />
            <Field label="Pickup point" name="pickup" />
            <Field label="Drop-off point" name="dropoff" />
            <Field label="Pickup time" name="time" type="time" />
            <Field label="Seats" name="seats" type="number" />
            <Field label="Monthly price (Le)" name="price" type="number" step="0.01" />
          </Form>
        ))}
    </>
  );
}
