import { lazy, Suspense, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, NavLink, Route, Routes, Navigate, useParams, useLocation, useNavigate } from "react-router-dom";
import { api, native, refresh, signOut, save, saved, forget } from "./api";
import { Field, Form, State, useLoad } from "./ui";
import { startAlerts, stopAlerts, forgetDevice } from "./alerts";
import { Unread } from "./unread";
import { ChevronLeft, Bell, GraduationCap, School as Building, Search, ShoppingBag, UserRound } from "lucide-react";
import { Crash } from "./crash";
import { flush, waiting } from "./queue";
import { Directory } from "./home";
const Profile = lazy(() => import("./directory").then((m) => ({ default: m.Profile })));
const Applications = lazy(() => import("./directory").then((m) => ({ default: m.Applications })));
const Pending = lazy(() => import("./directory").then((m) => ({ default: m.Pending })));
const SchoolAdmin = lazy(() => import("./directory").then((m) => ({ default: m.SchoolAdmin })));
const Classes = lazy(() => import("./academics").then((m) => ({ default: m.Classes })));
const ClassPage = lazy(() => import("./academics").then((m) => ({ default: m.ClassPage })));
const Reports = lazy(() => import("./academics").then((m) => ({ default: m.Reports })));
const Finance = lazy(() => import("./fees").then((m) => ({ default: m.Finance })));
const Alerts = lazy(() => import("./fees").then((m) => ({ default: m.Alerts })));
const Shop = lazy(() => import("./shop").then((m) => ({ default: m.Shop })));
const SchoolLists = lazy(() => import("./shop").then((m) => ({ default: m.SchoolLists })));
const ShopAdmin = lazy(() => import("./shop").then((m) => ({ default: m.ShopAdmin })));
const SchoolEvents = lazy(() => import("./community").then((m) => ({ default: m.SchoolEvents })));
const SchoolTransport = lazy(() => import("./community").then((m) => ({ default: m.SchoolTransport })));
const Platform = lazy(() => import("./platform").then((m) => ({ default: m.Platform })));
const AccountTools = lazy(() => import("./platform").then((m) => ({ default: m.AccountTools })));
const Reset = lazy(() => import("./platform").then((m) => ({ default: m.Reset })));
const PushSettings = lazy(() => import("./platform").then((m) => ({ default: m.PushSettings })));
const StudentHome = lazy(() => import("./students").then((m) => ({ default: m.StudentHome })));
const Activate = lazy(() => import("./students").then((m) => ({ default: m.Activate })));
const Verify = lazy(() => import("./students").then((m) => ({ default: m.Verify })));
const Billing = lazy(() => import("./extras").then((m) => ({ default: m.Billing })));
const DeleteAccount = lazy(() => import("./legal").then((m) => ({ default: m.DeleteAccount })));
const Legal = lazy(() => import("./legal").then((m) => ({ default: m.Legal })));
const Students = lazy(() => import("./manage").then((m) => ({ default: m.Students })));
const Sales = lazy(() => import("./manage").then((m) => ({ default: m.Sales })));
const Site = lazy(() => import("./more").then((m) => ({ default: m.Site })));
const Dashboard = lazy(() => import("./dashboard").then((m) => ({ default: m.Dashboard })));
const ReportCards = lazy(() => import("./roster").then((m) => ({ default: m.ReportCards })));
const Children = lazy(() => import("./admissions").then((m) => ({ default: m.Children })));
const Invitations = lazy(() => import("./office").then((m) => ({ default: m.Invitations })));
const TwoStep = lazy(() => import("./office").then((m) => ({ default: m.TwoStep })));
const WhatsAppCode = lazy(() => import("./office").then((m) => ({ default: m.WhatsAppCode })));
const Exports = lazy(() => import("./office").then((m) => ({ default: m.Exports })));
const Branding = lazy(() => import("./office").then((m) => ({ default: m.Branding })));
import "./index.css";

const link = (navigator as any).connection;
if (!link?.saveData && !/2g/.test(link?.effectiveType ?? "")) import("@fontsource-variable/inter");

type User = { name: string; phone: string; platformAdmin: boolean; studentId?: string };
type School = { _id: string; name: string; town: string; district: string; status: string };
const LEVELS = [
  ["nursery", "Nursery"],
  ["preschool", "Preschool"],
  ["kindergarten", "Kindergarten"],
  ["primary", "Primary"],
  ["jss", "Junior secondary"],
  ["sss", "Senior secondary"],
];
const ROLES = [
  ["admissions", "Admissions officer"],
  ["finance", "Finance officer"],
  ["teacher", "Teacher"],
  ["management", "Management"],
  ["transport", "Transport provider"],
  ["school_admin", "Administrator"],
];

function SignIn({ done }: { done: (u: User) => void }) {
  const [join, setJoin] = useState(false);
  return (
    <main className="mx-auto max-w-sm space-y-4 p-4 pt-12">
      <div className="hero">
        <img src="/icon-192.png" alt="" className="mb-3 h-12 w-12 rounded-xl ring-1 ring-white/20" />
        <h1>LearnUp</h1>
        <p className="text-slate-300">Connecting schools. Empowering families. Elevating futures.</p>
      </div>
      <Form
        key={String(join)}
        submit={join ? "Create account" : "Sign in"}
        action={async (d) => {
          await api(`/auth/${join ? "register" : "login"}`, "POST", { ...d, acceptTerms: d.acceptTerms === "on" });
          done(await api("/auth/me"));
        }}
      >
        {join && (
          <>
            <Field label="Full name" name="name" autoComplete="name" />
            <label className="flex gap-2 text-sm">
              <input type="checkbox" name="acceptTerms" required />I accept the terms and privacy notice, and I am 18 or
              older.
            </label>
          </>
        )}
        <Field
          label={join ? "Phone number" : "Phone number or student LearnUp ID"}
          name="phone"
          autoComplete="username"
          placeholder="076 123456"
        />
        {join && <WhatsAppCode />}
        {!join && (
          <label className="block text-sm">
            Authenticator code (only if you turned it on)
            <input className="input" name="totp" inputMode="numeric" />
          </label>
        )}
        <Field
          label="Password (8 characters or more)"
          name="password"
          type="password"
          minLength={8}
          autoComplete={join ? "new-password" : "current-password"}
        />
      </Form>
      <button className="underline" onClick={() => setJoin(!join)}>
        {join ? "I already have an account" : "Create an account"}
      </button>
      {!join && (
        <>
          <Reset />
          <Activate done={done} />
        </>
      )}
      <p className="text-sm">
        <a className="underline" href="/privacy">
          Privacy
        </a>{" "}
        ·{" "}
        <a className="underline" href="/terms">
          Terms
        </a>{" "}
        · Powered by Summit Technologies
      </p>
    </main>
  );
}

function Schools({ admin }: { admin: boolean }) {
  const { data, error, load } = useLoad<{ _id: string; role: string; schoolId: School }[]>("/schools/mine");
  return (
    <>
      <h1 className="text-2xl font-bold">{data?.length ? "Dashboard" : "My schools"}</h1>
      <Invitations done={load} />
      <State data={data} error={error} retry={load} />
      {data?.length === 0 && <p>You have no schools yet. Register one below.</p>}
      {!!data?.length && <Dashboard mine={data} />}
      <h2 className="text-xl font-semibold">Register a school</h2>
      {!admin && (
        <p className="text-sm">Schools join by invitation. Contact Summit Technologies for a registration code.</p>
      )}
      <Form
        submit="Register school"
        action={async (d, f) => {
          await api("/schools", "POST", { ...d, levels: f.getAll("levels") });
          await load();
        }}
      >
        {!admin && <Field label="Registration code from Summit" name="code" />}
        <Field label="School name" name="name" />
        <Field label="Town" name="town" />
        <Field label="District" name="district" />
        <fieldset>
          <legend className="text-sm font-medium">Levels taught</legend>
          {LEVELS.map(([v, l]) => (
            <label key={v} className="flex min-h-11 items-center gap-2">
              <input type="checkbox" name="levels" value={v} />
              {l}
            </label>
          ))}
        </fieldset>
      </Form>
    </>
  );
}

function Staff() {
  const { id } = useParams();
  const { data, error, load } = useLoad<{ _id: string; role: string; userId: User }[]>(`/schools/${id}/members`);
  return (
    <>
      <h1 className="text-2xl font-bold">Staff</h1>
      <State data={data} error={error} retry={load} />
      {data?.map((m) => (
        <div key={m._id} className="card">
          {m.userId.name}
          <p className="text-sm">
            {ROLES.find((r) => r[0] === m.role)?.[1]}, {m.userId.phone}
          </p>
          <button
            className="block underline"
            onClick={() =>
              confirm(`Remove ${m.userId.name} from this school?`) &&
              api(`/schools/${id}/members/${m._id}`, "DELETE").then(load, (e) => alert(e.message))
            }
          >
            Remove from school
          </button>
          {m.role === "teacher" && (
            <Form
              submit="Save WhatsApp number"
              action={async (d) => {
                await api(`/schools/${id}/members/${m._id}/whatsapp`, "PUT", d);
                await load();
              }}
            >
              <Field
                label="WhatsApp number shown to parents (empty to hide)"
                name="whatsapp"
                type="tel"
                defaultValue={(m as any).whatsapp}
                required={false}
              />
            </Form>
          )}
        </div>
      ))}
      <Form
        submit="Add staff member"
        action={async (d) => {
          await api(`/schools/${id}/members`, "POST", d);
          await load();
        }}
      >
        <Field label="Their registered phone number" name="phone" type="tel" />
        <label className="block text-sm font-medium">
          Role
          <select name="role" className="input mt-1">
            {ROLES.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
      </Form>
    </>
  );
}

function Back() {
  const { pathname } = useLocation(),
    go = useNavigate();
  return /^\/(find\/|schools\/|applications)/.test(pathname) ? (
    <button className="-ml-1 flex min-h-10 items-center gap-1 font-semibold text-slate-600" onClick={() => go(-1)}>
      <ChevronLeft size={20} aria-hidden />
      Back
    </button>
  ) : null;
}

function App() {
  const [user, setUser] = useState<User | null>(() => saved<User>("/auth/me") ?? null),
    [offline, setOffline] = useState(!navigator.onLine);
  useEffect(() => {
    const sync = () => setOffline(!navigator.onLine);
    addEventListener("online", sync);
    addEventListener("offline", sync);
    const cached = saved<User>("/auth/me");
    refresh()
      .then(async (ok) => {
        if (!ok) {
          forget();
          return setUser(null);
        }
        const me = await api<User>("/auth/me");
        save("/auth/me", me);
        setUser(me);
      })
      .catch(() => setUser(cached ?? null));
    return () => {
      removeEventListener("online", sync);
      removeEventListener("offline", sync);
    };
  }, []);
  useEffect(() => {
    if (user) save("/auth/me", user);
  }, [user]);
  useEffect(() => {
    if (user && !user.studentId) startAlerts().catch(console.error);
  }, [user?.phone]);
  const [queued, setQueued] = useState(0);
  useEffect(() => {
    const count = () => setQueued(waiting()),
      send = () => user && flush().then(count);
    send();
    count();
    addEventListener("online", send);
    addEventListener("queue", count);
    return () => {
      removeEventListener("online", send);
      removeEventListener("queue", count);
    };
  }, [user?.phone]);
  const banner = offline && (
    <p role="status" className="bg-amber p-2 text-center text-navy">
      You’re offline. Showing saved information; changes can’t be saved.
    </p>
  );
  if (user?.studentId)
    return (
      <>
        {banner}
        <StudentHome
          signOut={() =>
            forgetDevice()
              .then(signOut)
              .then(stopAlerts)
              .then(
                () => setUser(null),
                (e) => alert(e.message),
              )
          }
        />
      </>
    );
  return (
    <BrowserRouter>
      {banner}
      {queued > 0 && (
        <button className="w-full bg-amber p-2 text-navy" onClick={() => flush()}>
          {queued} attendance record{queued > 1 && "s"} waiting to send. Tap to retry.
        </button>
      )}
      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-10 flex justify-around border-t border-slate-200 bg-white px-1 pt-1 pb-[max(6px,env(safe-area-inset-bottom))] md:top-0 md:bottom-auto md:justify-center md:gap-4 md:border-b md:border-t-0"
      >
        {(
          [
            ["/", "Find schools", Search],
            ...(user
              ? [
                  ["/children", "Children", GraduationCap],
                  ["/shop", "Shop", ShoppingBag],
                  ["/alerts", "Alerts", Bell],
                  ["/schools", "Manage", Building],
                ]
              : []),
            ["/account", user ? "Account" : "Sign in", UserRound],
          ] as [string, string, typeof Bell][]
        ).map(([to, label, Icon]) => (
          <NavLink
            key={to}
            to={to}
            end={to === "/"}
            className={({ isActive }) =>
              `flex min-h-13 min-w-0 flex-1 flex-col items-center justify-center rounded-xl text-[11px] font-semibold md:flex-none md:px-4 ${isActive ? "bg-emerald-50 text-emerald-800" : "text-slate-500"}`
            }
          >
            <Icon size={21} aria-hidden />
            <span className="whitespace-nowrap">
              {label === "Find schools" ? (
                <>
                  <span className="sr-only">Find schools</span>
                  <span aria-hidden>Find</span>
                </>
              ) : (
                label
              )}
              {to === "/alerts" && <Unread />}
            </span>
          </NavLink>
        ))}
      </nav>
      <main className="mx-auto max-w-xl space-y-4 p-4 pb-28 md:pt-24">
        <Crash>
          <Back />
          <Suspense fallback={<p role="status">Loading…</p>}>
            <Routes>
              <Route path="/" element={<Directory />} />
              <Route path="/find/:id" element={<Profile signedIn={!!user} />} />
              <Route
                path="/account"
                element={
                  !user ? (
                    <SignIn done={setUser} />
                  ) : (
                    <div className="space-y-3">
                      <div className="card space-y-3">
                        <h1 className="text-xl font-bold">{user.name}</h1>
                        <p>{user.phone}</p>
                        <button
                          className="btn"
                          onClick={() =>
                            signOut()
                              .then(stopAlerts)
                              .then(
                                () => setUser(null),
                                (e) => alert(e.message),
                              )
                          }
                        >
                          Sign out
                        </button>
                      </div>
                      <PushSettings />
                      <TwoStep />
                      <AccountTools />
                      <DeleteAccount />
                      {user.platformAdmin && (
                        <>
                          <Platform />
                          <Billing />
                          <Sales />
                          <Pending />
                          <ShopAdmin />
                        </>
                      )}
                    </div>
                  )
                }
              />
              {user && (
                <>
                  <Route path="/schools/:id/reports" element={<Reports />} />
                  <Route path="/schools/:id/students" element={<Students />} />
                  <Route path="/schools/:id/branding" element={<Branding />} />
                  <Route path="/schools/:id/exports" element={<Exports />} />
                  <Route path="/schools/:id/classes" element={<Classes />} />
                  <Route path="/schools/:id/classes/:classId/report-cards" element={<ReportCards />} />
                  <Route path="/schools/:id/classes/:classId" element={<ClassPage />} />
                  <Route path="/shop" element={<Shop />} />
                  <Route path="/schools/:id/lists" element={<SchoolLists />} />
                  <Route path="/schools/:id/events" element={<SchoolEvents />} />
                  <Route path="/schools/:id/transport" element={<SchoolTransport />} />
                  <Route path="/alerts" element={<Alerts />} />
                  <Route path="/schools/:id/finance" element={<Finance />} />
                  <Route path="/children" element={<Children />} />
                  <Route path="/applications" element={<Applications />} />
                  <Route path="/schools" element={<Schools admin={!!user.platformAdmin} />} />
                  <Route path="/schools/:id/staff" element={<Staff />} />
                  <Route path="/schools/:id/admin" element={<SchoolAdmin />} />
                </>
              )}
              <Route path="*" element={<Navigate to="/account" />} />
            </Routes>
          </Suspense>
        </Crash>
      </main>
    </BrowserRouter>
  );
}

createRoot(document.getElementById("root")!).render(
  <Suspense fallback={null}>
    {location.pathname.startsWith("/site/") ? (
      <Site id={location.pathname.slice(6)} />
    ) : ["/privacy", "/terms"].includes(location.pathname) ? (
      <Legal page={location.pathname} />
    ) : location.pathname.startsWith("/verify/") ? (
      <Verify token={location.pathname.slice(8)} />
    ) : (
      <App />
    )}
  </Suspense>,
);
if ("serviceWorker" in navigator && import.meta.env.PROD && !native) navigator.serviceWorker.register("/sw.js");
