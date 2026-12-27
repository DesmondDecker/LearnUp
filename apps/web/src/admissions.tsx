import { Link } from "react-router-dom";
import { BookOpen, Bus, CalendarDays, ChartColumn, Ellipsis, IdCard, ListChecks, Wallet } from "lucide-react";
import { Claim } from "./roster";
import { photo } from "./extras";
import { useState } from "react";
import { api, download } from "./api";
import { Transfer, ParentTransfers } from "./transfers";
import { ChildFees } from "./fees";
import { ChildList } from "./shop";
import { ChildEvents, ChildTransport } from "./community";
import { PriorUpload } from "./extras";
import { StudentTools } from "./students";
import { Record, ChildClass } from "./academics";
import { native } from "./api";
import { Directory, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import { Form, State, useLoad } from "./ui";

// Phone photos are resized before upload to save data.
export async function shrink(file: File): Promise<Blob> {
  if (!file.type.startsWith("image/")) return file;
  const img = await createImageBitmap(file),
    scale = Math.min(1, 1600 / Math.max(img.width, img.height));
  const c = Object.assign(document.createElement("canvas"), { width: img.width * scale, height: img.height * scale });
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((ok) => c.toBlob((b) => ok(b && b.size < file.size ? b : file), "image/jpeg", 0.8));
}

export function Documents({ a, done }: { a: any; done: () => void }) {
  const [msg, setMsg] = useState("");
  const open = ["submitted", "info_requested"].includes(a.status);
  async function upload(files: FileList) {
    try {
      for (const f of Array.from(files)) {
        setMsg(`Uploading ${f.name}…`);
        await api(`/applications/${a._id}/documents?name=${encodeURIComponent(f.name)}`, "POST", await shrink(f));
      }
      setMsg("Uploaded.");
      done();
    } catch (e) {
      setMsg((e as Error).message);
    }
  }
  return (
    <div className="space-y-2">
      <Files a={a} />
      {open && (
        <label className="block text-sm font-medium">
          Add photo or PDF (up to 5 MB each)
          <input
            className="mt-1 block w-full"
            type="file"
            multiple
            accept="image/jpeg,image/png,application/pdf"
            onChange={(e) => e.target.files && upload(e.target.files)}
          />
        </label>
      )}
      {msg && (
        <p role="status" className="text-sm">
          {msg}
        </p>
      )}
      {a.status === "info_requested" && (
        <Form
          submit="Send reply"
          action={async (d) => {
            await api(`/applications/${a._id}/reply`, "POST", d);
            done();
          }}
        >
          <label className="block text-sm">
            Your reply
            <textarea className="input" name="reply" required />
          </label>
        </Form>
      )}
    </div>
  );
}

// The Android webview can't download blobs, so hand the file to the phone's viewer apps.
export async function shareFile(blob: Blob, mime: string) {
  const data = await new Promise<string>((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(",")[1]);
    r.onerror = no;
    r.readAsDataURL(blob);
  });
  const { uri } = await Filesystem.writeFile({
    path: `document.${mime === "text/plain" ? "txt" : mime.split("/")[1]}`,
    data,
    directory: Directory.Cache,
  });
  await Share.share({ files: [uri] });
}

function Files({ a }: { a: any }) {
  const [view, setView] = useState<{ url: string; name: string }>();
  return (
    <>
      {a.documents.map((d: any) => (
        <button
          key={d.fileId}
          className="mr-3 underline"
          onClick={() =>
            download(`/applications/${a._id}/documents/${d.fileId}`)
              .then(async (b) =>
                native ? shareFile(b, d.mime) : setView({ url: URL.createObjectURL(b), name: d.name }),
              )
              .catch((e) => alert(e.message))
          }
        >
          View {d.name}
        </button>
      ))}
      {view && (
        <a className="block underline" href={view.url} download={view.name}>
          Save {view.name} to open it
        </a>
      )}
    </>
  );
}

export function Review({ a, done }: { a: any; done: () => void }) {
  return (
    <>
      <Files a={a} />
      {a.feeReference ? (
        <p className="text-sm">Application fee: {a.feeReference}</p>
      ) : (
        <Form
          submit="Record application fee"
          action={async (d) => {
            await api(`/schools/${a.schoolId}/applications/${a._id}/fee`, "POST", d);
            done();
          }}
        >
          <label className="block text-sm">
            Receipt or reference (if a fee applies)
            <input className="input" name="reference" required />
          </label>
        </Form>
      )}
      {["submitted", "info_requested"].includes(a.status) && (
        <Form
          submit="Save decision"
          action={async (d) => {
            await api(
              `/schools/${a.schoolId}/applications/${a._id}/decision`,
              "POST",
              Object.fromEntries(Object.entries(d).filter(([, v]) => v)),
            );
            done();
          }}
        >
          <label className="block text-sm">
            Decision
            <select name="decision" className="input">
              <option value="info_requested">Ask for more information</option>
              <option value="approved">Approve</option>
              <option value="rejected">Reject</option>
            </select>
          </label>
          <label className="block text-sm">
            Note to parent (needed unless approving)
            <input name="note" className="input" />
          </label>
          <label className="block text-sm">
            Admission number (optional)
            <input name="admissionNumber" className="input" />
          </label>
          <label className="block text-sm">
            Existing LearnUp ID, if this child is already registered
            <input name="learnupId" className="input" />
          </label>
        </Form>
      )}
    </>
  );
}

export function Children() {
  const { data, error, load } = useLoad<any[]>("/me/children");
  return (
    <>
      <h1 className="text-2xl font-bold">My children</h1>
      <Link className="underline" to="/applications">
        Applications
      </Link>
      <State data={data} error={error} retry={load} />
      {data?.length === 0 && <p>Children appear here once a school approves your application.</p>}
      {data?.map((c) => (
        <ChildCard key={c.student._id} child={c} />
      ))}
      <Claim done={load} />
      <ParentTransfers />
    </>
  );
}

const TABS = [
  ["Results", ChartColumn],
  ["Fees", Wallet],
  ["Class", BookOpen],
  ["Calendar", CalendarDays],
  ["List", ListChecks],
  ["Transport", Bus],
  ["ID card", IdCard],
  ["More", Ellipsis],
] as const;

function ChildCard({ child: c }: { child: any }) {
  const [tab, setTab] = useState(""),
    id = c.student._id;
  return (
    <div className="card">
      <div className="flex items-center gap-3">
        {c.enrolment?.schoolId.logo ? (
          <img src={photo(c.enrolment.schoolId.logo)} alt="" className="h-12 w-12 flex-none rounded-2xl object-cover" />
        ) : (
          <span className="monogram" aria-hidden>
            {c.student.fullName[0]}
          </span>
        )}
        <div className="min-w-0">
          <h2 className="truncate text-lg">{c.student.fullName}</h2>
          <p className="truncate text-sm text-slate-500">
            {c.enrolment ? `${c.enrolment.schoolId.name}, ${c.enrolment.className}` : "Not currently enrolled"}
          </p>
        </div>
      </div>
      <div role="tablist" className="mt-4 grid grid-cols-4 gap-2">
        {TABS.map(([name, Icon]) => (
          <button
            key={name}
            role="tab"
            aria-selected={tab === name}
            className="tile !min-h-16 !gap-1 aria-selected:!border-green aria-selected:!bg-emerald-50"
            onClick={() => setTab(tab === name ? "" : name)}
          >
            <Icon size={20} aria-hidden />
            {name}
          </button>
        ))}
      </div>
      {tab && (
        <div role="tabpanel" className="mt-3" key={tab}>
          {tab === "Results" && <Record id={id} />}
          {tab === "Fees" && <ChildFees id={id} />}
          {tab === "Class" && <ChildClass id={id} />}
          {tab === "Calendar" && <ChildEvents id={id} />}
          {tab === "List" && <ChildList id={id} />}
          {tab === "Transport" && <ChildTransport id={id} />}
          {tab === "ID card" && (
            <>
              <p className="text-sm">{c.student.learnupId}</p>
              <StudentTools id={id} />
            </>
          )}
          {tab === "More" && (
            <>
              <PriorUpload id={id} />
              {c.enrolment && <Transfer child={c} done={() => location.reload()} />}
            </>
          )}
        </div>
      )}
    </div>
  );
}
