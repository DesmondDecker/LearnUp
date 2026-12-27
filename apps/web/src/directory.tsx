import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, BASE } from "./api";
import { SchoolTransfers } from "./transfers";
import { Pager, SchoolSetup } from "./more";
import { ImagePick, SchoolExtras, photo } from "./extras";
import { Documents, Review, shrink } from "./admissions";
import { Field, Form, State, useLoad } from "./ui";

const PATHS = {
  enrolled: "My child is already enrolled",
  admission: "Apply for admission",
  early_years: "First time at school",
} as const;
type Kind = keyof typeof PATHS;

export function Profile({ signedIn }: { signedIn: boolean }) {
  const { id } = useParams(),
    go = useNavigate();
  const { data: s, error, load } = useLoad<any>(`/public/schools/${id}`);
  const [kind, setKind] = useState<Kind>();
  if (!s) return <State data={s} error={error} retry={load} />;
  return (
    <>
      {s.logo && <img src={photo(s.logo)} alt="" className="h-20 w-20 rounded-2xl object-cover" />}
      <h1 className="text-2xl font-bold">{s.name}</h1>
      <p>
        Verified school in {s.town}, {s.district}
      </p>
      {s.photos?.map((ph: string) => (
        <img key={ph} src={`${BASE}/public/photos/${ph}`} alt={s.name} loading="lazy" className="w-full rounded-2xl" />
      ))}
      <div className="card space-y-2">
        {s.applicationFee > 0 && (
          <p>
            <b>Application fee:</b> Le {(s.applicationFee / 100).toFixed(2)}, paid to the school
          </p>
        )}
        {[
          ["About", s.about],
          ["Address", s.address],
          ["Facilities", s.facilities],
          ["Admission requirements", s.admissionRequirements],
          ["Admission deadline", s.admissionDeadline?.slice(0, 10)],
        ].map(
          ([k, v]) =>
            v && (
              <p key={k} className="whitespace-pre-line">
                <b>{k}:</b> {v}
              </p>
            ),
        )}
        {s.phone && (
          <a className="block underline" href={`tel:${s.phone}`}>
            Call {s.phone}
          </a>
        )}
        {s.website && (
          <a className="block underline" href={s.website} target="_blank" rel="noreferrer">
            School website
          </a>
        )}
        {s.location && (
          <a
            className="block underline"
            target="_blank"
            rel="noreferrer"
            href={`https://www.openstreetmap.org/?mlat=${s.location.coordinates[1]}&mlon=${s.location.coordinates[0]}&zoom=16`}
          >
            View on map
          </a>
        )}
        {s.location && navigator.onLine && (
          <iframe
            title="School location"
            loading="lazy"
            className="h-56 w-full rounded-lg border-0"
            src={`https://www.openstreetmap.org/export/embed.html?bbox=${s.location.coordinates[0] - 0.01},${s.location.coordinates[1] - 0.008},${s.location.coordinates[0] + 0.01},${s.location.coordinates[1] + 0.008}&marker=${s.location.coordinates[1]},${s.location.coordinates[0]}`}
          />
        )}
      </div>
      {!signedIn ? (
        <Link className="btn block content-center text-center" to="/account">
          Sign in to apply or register a child
        </Link>
      ) : (
        Object.entries(PATHS).map(([k, l]) => (
          <button key={k} className="btn w-full" aria-pressed={kind === k} onClick={() => setKind(k as Kind)}>
            {l}
          </button>
        ))
      )}
      {signedIn && kind && (
        <Form
          key={kind}
          submit="Send to school"
          action={async (d, f) => {
            await api("/applications", "POST", { ...d, schoolId: id, type: kind, answers: f.getAll("answers") });
            go("/applications");
          }}
        >
          <h2 className="font-semibold">{PATHS[kind]}</h2>
          <Field label="Child’s full name" name="childName" />
          <Field label="Date of birth" name="dateOfBirth" type="date" />
          <label className="block text-sm font-medium">
            Gender
            <select name="gender" className="input mt-1">
              <option value="female">Female</option>
              <option value="male">Male</option>
            </select>
          </label>
          {kind !== "enrolled" && s.classesOffered?.length ? (
            <label className="block text-sm">
              Class applying for
              <select className="input" name="classSought">
                {s.classesOffered.map((c: string) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
          ) : (
            <Field label={kind === "enrolled" ? "Current class" : "Class applying for"} name="classSought" />
          )}
          {kind !== "enrolled" && s.questions?.map((q: string) => <Field key={q} label={q} name="answers" />)}
          <Field label="Your relationship to the child" name="relationship" />
          {kind === "enrolled" && (
            <Field label="Admission number (if you have it)" name="admissionNumber" required={false} />
          )}
          {kind === "early_years" && (
            <>
              <Field label="Emergency contact name and phone" name="emergencyContact" />
              <Field label="Health or care needs (optional)" name="careNotes" required={false} />
            </>
          )}
        </Form>
      )}
    </>
  );
}

const Item = ({ a, who, children }: { a: any; who: string; children?: React.ReactNode }) => (
  <div className="card">
    <h2 className="font-semibold">{a.childName}</h2>
    <p className="text-sm">
      {PATHS[a.type as Kind]}, {a.classSought}. {who}. Status: {a.status.replace("_", " ")}
    </p>
    {a.schoolNote && <p className="text-sm">School note: {a.schoolNote}</p>}
    {children}
  </div>
);

export function Applications() {
  const { data, error, load } = useLoad<any[]>("/applications/mine");
  return (
    <>
      <h1 className="text-2xl font-bold">Applications</h1>
      <State data={data} error={error} retry={load} />
      {data?.length === 0 && (
        <p>
          No applications yet.{" "}
          <Link className="underline" to="/">
            Find your child’s school
          </Link>
          .
        </p>
      )}
      {data?.map((a) => (
        <Item key={a._id} a={a} who={a.schoolId.name}>
          <Documents a={a} done={load} />
        </Item>
      ))}
    </>
  );
}

export function SchoolAdmin() {
  const { id } = useParams();
  const [page, setPage] = useState(1);
  const { data, error, load } = useLoad<any[]>(`/schools/${id}/applications?page=${page}`);
  const [saved, setSaved] = useState(false);
  return (
    <>
      <h1 className="text-2xl font-bold">Applications received</h1>
      <State data={data} error={error} retry={load} />
      {data?.length === 0 && <p>No applications yet.</p>}
      {data?.map((a) => (
        <Item key={a._id} a={a} who={`${a.parentId.name}, ${a.parentId.phone}`}>
          <p className="text-sm">
            Born {a.dateOfBirth}, {a.gender}. Parent’s relationship: {a.relationship}.{" "}
            {a.admissionNumber && `Admission no. ${a.admissionNumber}. `}
            {a.emergencyContact && `Emergency: ${a.emergencyContact}. `}
            {a.careNotes}
          </p>
          {a.answers?.map((x: any) => (
            <p key={x.question} className="text-sm">
              {x.question}: {x.answer}
            </p>
          ))}
          {a.parentReply && <p className="text-sm">Parent reply: {a.parentReply}</p>}
          <Review a={a} done={load} />
        </Item>
      ))}
      <Pager page={page} set={setPage} more={data?.length === 50} />
      <SchoolSetup id={id!} />
      <SchoolTransfers id={id!} />
      <SchoolExtras id={id!} />
      <ImagePick label="School logo" path={`/schools/${id}/logo`} />
      <Form
        submit="Set support access"
        action={async (d) => {
          await api(`/schools/${id}/support-access`, "POST", d);
          setSaved(true);
        }}
      >
        <label className="block text-sm">
          Let LearnUp support see your student list
          <select className="input" name="hours">
            <option value="0">Off</option>
            <option value="4">For 4 hours</option>
            <option value="24">For 24 hours</option>
          </select>
        </label>
      </Form>
      <h2 className="text-xl font-semibold">Update public profile</h2>
      <p className="text-sm">Fill in only what you want to change.</p>
      <Form
        submit="Save student login setting"
        action={async (d) => {
          await api(`/schools/${id}/profile`, "PATCH", d);
          setSaved(true);
        }}
      >
        <label className="block text-sm">
          Student logins
          <select className="input" name="studentAccounts">
            <option value="false">Off</option>
            <option value="true">On</option>
          </select>
        </label>
      </Form>
      <label className="block text-sm font-medium">
        Add school photo
        <input
          type="file"
          accept="image/*"
          className="block"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (f)
              try {
                await api(`/schools/${id}/photos`, "POST", await shrink(f));
                setSaved(true);
              } catch (x) {
                alert((x as Error).message);
              }
          }}
        />
      </label>
      <Form
        submit="Save application fee"
        action={async (d) => {
          await api(`/schools/${id}/profile`, "PATCH", d);
          setSaved(true);
        }}
      >
        <Field label="Application fee (Le, 0 for none)" name="applicationFee" type="number" step="0.01" min="0" />
      </Form>
      <Form
        submit="Save admission form"
        action={async (d) => {
          await api(`/schools/${id}/profile`, "PATCH", d);
          setSaved(true);
        }}
      >
        <p className="text-sm">Saving replaces the previous form.</p>
        <label className="block text-sm">
          Classes open, one per line
          <textarea className="input" name="classesOffered" />
        </label>
        <label className="block text-sm">
          Extra questions, one per line
          <textarea className="input" name="questions" />
        </label>
        <Field
          label="Documents needed before approval (0 to 6)"
          name="minDocuments"
          type="number"
          min="0"
          max="6"
          defaultValue="0"
        />
      </Form>
      <Form
        submit="Save profile"
        action={async (d) => {
          setSaved(false);
          await api(`/schools/${id}/profile`, "PATCH", Object.fromEntries(Object.entries(d).filter(([, v]) => v)));
          setSaved(true);
        }}
      >
        {[
          ["about", "About"],
          ["address", "Address"],
          ["phone", "Contact phone"],
          ["website", "Website"],
          ["facilities", "Facilities"],
          ["admissionRequirements", "Admission requirements"],
          ["admissionDeadline", "Admission deadline", "date"],
          ["lat", "Latitude", "number"],
          ["lng", "Longitude", "number"],
        ].map(([n, l, t]) => (
          <Field key={n} name={n} label={l} type={t} step="any" required={false} />
        ))}
      </Form>
      {saved && <p role="status">Profile saved.</p>}
    </>
  );
}

export function Pending() {
  const { data, error, load } = useLoad<any[]>("/schools/pending");
  return (
    <>
      <h2 className="text-xl font-semibold">Schools awaiting verification</h2>
      <State data={data} error={error} retry={load} />
      {data?.length === 0 && <p>None waiting.</p>}
      {data?.map((s) => (
        <div key={s._id} className="card">
          {s.name}, {s.town}
          <button
            className="btn mt-2 block"
            onClick={() => api(`/schools/${s._id}/verify`, "PATCH").then(load, (e) => alert(e.message))}
          >
            Verify school
          </button>
        </div>
      ))}
    </>
  );
}
