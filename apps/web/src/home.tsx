import { useState } from "react";
import { Link } from "react-router-dom";
import { BASE } from "./api";
import { Field, Form, State, useLoad } from "./ui";

const photo = (id: string) => `${BASE}/public/photos/${id}`;

export function Directory() {
  const [query, setQuery] = useState("");
  const [geo, setGeo] = useState("");
  const [page, setPage] = useState(1);
  const { data, error, load } = useLoad<any[]>(`/public/schools?${query}&page=${page}`);
  const nearby = () =>
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setGeo("");
        setPage(1);
        setQuery(`lat=${p.coords.latitude}&lng=${p.coords.longitude}`);
      },
      () => setGeo("Location unavailable. Search by town or district instead."),
      { timeout: 10000 },
    );
  return (
    <>
      <header className="hero">
        <h1>Find a school</h1>
        <p className="text-slate-300">
          Verified schools across Sierra Leone. Apply or connect your child from your phone.
        </p>
      </header>
      <Form
        submit="Search"
        action={async (d) => {
          setPage(1);
          setQuery(new URLSearchParams(d).toString());
        }}
      >
        <Field label="School, town or district" name="q" required={false} />
        <label className="block text-sm font-medium">
          Level
          <select name="level" className="input mt-1">
            <option value="">All levels</option>
            {["nursery", "preschool", "kindergarten", "primary", "jss", "sss"].map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
        </label>
      </Form>
      <button className="underline" onClick={nearby}>
        Show schools near me
      </button>
      {geo && <p role="alert">{geo}</p>}
      <State data={data} error={error} retry={load} />
      {data?.length === 0 && <p>No verified schools match. Try another town or level.</p>}
      {data?.map((s) => (
        <Link key={s._id} to={`/find/${s._id}`} className="card flex items-center gap-4">
          {s.logo ? (
            <img src={photo(s.logo)} alt="" loading="lazy" className="h-12 w-12 flex-none rounded-2xl object-cover" />
          ) : (
            <span className="monogram" aria-hidden>
              {s.name[0]}
            </span>
          )}
          <span className="min-w-0">
            <h2 className="truncate">{s.name}</h2>
            <p className="text-sm text-slate-500">
              {s.town}, {s.district}
            </p>
          </span>
        </Link>
      ))}
      <div className="flex gap-4">
        {page > 1 && (
          <button className="underline" onClick={() => setPage(page - 1)}>
            Previous
          </button>
        )}
        {data?.length === 20 && (
          <button className="underline" onClick={() => setPage(page + 1)}>
            Next
          </button>
        )}
      </div>
    </>
  );
}
