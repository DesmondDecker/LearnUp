import { useState } from "react";
import { Link } from "react-router-dom";
import {
  BarChart3,
  BookOpen,
  Bus,
  Download,
  Image,
  CalendarDays,
  Check,
  ChevronRight,
  ClipboardList,
  GraduationCap,
  ListChecks,
  Users,
  Wallet,
} from "lucide-react";
import { photo } from "./extras";
import { State, useLoad } from "./ui";

const GROUPS: [string, [string, string, typeof Bus, string[]][]][] = [
  [
    "People",
    [
      ["admin", "Profile and applications", ClipboardList, ["school_admin", "admissions"]],
      ["students", "Students", GraduationCap, ["school_admin", "admissions"]],
      ["staff", "Staff", Users, ["school_admin", "management"]],
    ],
  ],
  [
    "Teaching",
    [
      ["classes", "Classes", BookOpen, ["school_admin", "management", "teacher"]],
      ["events", "Calendar", CalendarDays, ["school_admin", "management"]],
      ["reports", "Reports", BarChart3, ["school_admin", "management"]],
    ],
  ],
  [
    "Money and services",
    [
      ["finance", "Fees", Wallet, ["school_admin", "finance"]],
      ["lists", "Term lists", ListChecks, ["school_admin", "management"]],
      ["transport", "Transport", Bus, ["school_admin", "transport"]],
      ["branding", "Logo", Image, ["school_admin"]],
      ["exports", "Exports", Download, ["school_admin", "management", "finance"]],
    ],
  ],
];
const ROLE: Record<string, string> = {
  school_admin: "Administrator",
  management: "Management",
  admissions: "Admissions",
  finance: "Finance",
  teacher: "Teacher",
  transport: "Transport provider",
};

function School({ m }: { m: any }) {
  const s = m.schoolId,
    base = `/schools/${s._id}`;
  const { data, error, load } = useLoad<any>(`${base}/summary`);
  const stats = data
    ? (
        [
          ["admin", "Waiting applications", data.waiting],
          ["students", "Enrolled", data.students],
          ["finance", "Owed by families", data.owed === null ? null : `Le ${(data.owed / 100).toLocaleString()}`],
          [
            "reports",
            data.present < 0 ? "Attendance not marked today" : "Present today",
            data.present === null ? null : data.present < 0 ? "–" : `${data.present}%`,
          ],
        ] as [string, string, unknown][]
      ).filter((x) => x[2] !== null)
    : [];
  const left = data?.setup.filter((x: any) => !x[2]).length;
  return (
    <div className="space-y-4">
      <header className="hero">
        {s.logo && (
          <img src={photo(s.logo)} alt="" className="float-right h-16 w-16 rounded-2xl bg-white object-cover" />
        )}
        <p className="text-sm text-slate-300">
          {ROLE[m.role]} · {s.town}, {s.district}
        </p>
        <h2 className="!text-white text-2xl">{s.name}</h2>
        <span
          className={`mt-2 inline-block rounded-full px-3 py-1 text-xs font-bold ${s.status === "verified" ? "bg-green text-navy" : "bg-amber text-navy"}`}
        >
          {s.status === "verified" ? "Verified" : "Awaiting verification"}
        </span>
      </header>
      {!data && <State data={data} error={error} retry={load} />}
      {stats.length > 0 && (
        <div className="grid grid-cols-2 gap-3">
          {stats.map(([path, label, value]) => (
            <Link key={label} to={`${base}/${path}`} className="card block !p-4">
              <b className="block text-2xl text-navy">{String(value)}</b>
              <span className="text-sm text-slate-500">{label}</span>
            </Link>
          ))}
        </div>
      )}
      {data?.transfers > 0 && (
        <Link to={`${base}/admin`} className="card flex items-center justify-between !border-amber">
          {data.transfers} transfer{data.transfers > 1 && "s"} need your answer
          <ChevronRight size={20} aria-hidden />
        </Link>
      )}
      {left > 0 && (
        <section className="card">
          <h2>Finish setting up</h2>
          <p className="text-sm text-slate-500">
            {data.setup.length - left} of {data.setup.length} done
          </p>
          <progress className="my-2 w-full" max={data.setup.length} value={data.setup.length - left} />
          {data.setup.map(([path, label, done]: [string, string, boolean]) => (
            <Link key={label} to={`${base}/${path}`} className="flex min-h-11 items-center gap-3 text-sm">
              <span
                className={`grid h-6 w-6 place-items-center rounded-full ${done ? "bg-green text-white" : "border-2 border-slate-300"}`}
              >
                {done && <Check size={14} aria-label="Done" />}
              </span>
              <span className={done ? "text-slate-400 line-through" : "font-semibold"}>{label}</span>
            </Link>
          ))}
        </section>
      )}
      {GROUPS.map(([title, tiles]) => {
        const mine = tiles.filter((t) => t[3].includes(m.role));
        return (
          mine.length > 0 && (
            <section key={title}>
              <h2 className="mb-2">{title}</h2>
              <div className="grid grid-cols-3 gap-2">
                {mine.map(([path, label, Icon]) => (
                  <Link key={path} to={`${base}/${path}`} className="tile">
                    <Icon size={22} aria-hidden />
                    {label}
                  </Link>
                ))}
              </div>
            </section>
          )
        );
      })}
    </div>
  );
}

export function Dashboard({ mine }: { mine: any[] }) {
  const [id, setId] = useState(localStorage.getItem("school") ?? "");
  const current = mine.find((m) => m.schoolId._id === id) ?? mine[0];
  return (
    <>
      {mine.length > 1 && (
        <label className="block text-sm font-semibold">
          Your school
          <select
            className="input"
            value={current.schoolId._id}
            onChange={(e) => {
              setId(e.target.value);
              localStorage.setItem("school", e.target.value);
            }}
          >
            {mine.map((m) => (
              <option key={m._id} value={m.schoolId._id}>
                {m.schoolId.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <School key={current.schoolId._id} m={current} />
    </>
  );
}
