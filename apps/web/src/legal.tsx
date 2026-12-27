import { useState } from "react";
import { stopAlerts } from "./alerts";
import { api } from "./api";
import { Field, Form } from "./ui";

const PRIVACY: [string, string][] = [
  ["Who runs LearnUp", "Summit Technologies, Freetown, Sierra Leone."],
  [
    "What we collect",
    "Your name, phone number and password (stored scrambled). For a child: name, date of birth, gender, class, documents you upload, any health or care needs you enter, attendance, results, fees and transport records.",
  ],
  [
    "Why",
    "To run admissions, school records, fees, orders, transport and notices. We do not sell personal data or show adverts.",
  ],
  [
    "Who sees it",
    "You, and the staff of the school or transport provider who need it for their job. A student card’s QR code shows the child’s name, LearnUp ID and school to whoever scans it.",
  ],
  [
    "Services involved",
    "Hosting and database providers, your browser’s notification service if you turn alerts on, and OpenStreetMap when a school map is shown.",
  ],
  [
    "Keeping and deleting",
    "You can delete your account from the Account page. A school keeps its records about a child. Ask the school or LearnUp support to correct or remove them.",
  ],
  ["Questions", "Use Get help on the Account page."],
];
const TERMS: [string, string][] = [
  [
    "Accounts",
    "Give true information, keep your password private and use only your own phone number. Parents and guardians register children.",
  ],
  [
    "Schools",
    "Schools are responsible for the accuracy of their records, fees and notices, and may use family data only for school purposes.",
  ],
  ["Payments", "Fees and orders are paid to the school or seller outside the app. LearnUp records what they enter."],
  ["Misuse", "Accounts that misuse the service or try to reach other people’s data will be disabled."],
];

export const Legal = ({ page }: { page: string }) => (
  <main className="mx-auto max-w-xl space-y-3 p-4">
    <a className="underline" href="/">
      Back to LearnUp
    </a>
    <h1 className="text-2xl font-bold">{page === "/terms" ? "Terms of use" : "Privacy notice"}</h1>
    <p className="text-sm">Version December 2026</p>
    {(page === "/terms" ? TERMS : PRIVACY).map(([h, t]) => (
      <section key={h}>
        <h2 className="font-semibold">{h}</h2>
        <p>{t}</p>
      </section>
    ))}
  </main>
);

export function DeleteAccount() {
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button className="block underline" onClick={() => setOpen(true)}>
        Delete my account
      </button>
    );
  return (
    <Form
      submit="Delete permanently"
      action={async (d) => {
        await api("/auth/delete", "POST", d);
        await stopAlerts();
        location.assign("/");
      }}
    >
      <p className="text-sm">This removes your sign-in and your link to your children. It cannot be undone.</p>
      <Field label="Your password" name="password" type="password" />
    </Form>
  );
}
