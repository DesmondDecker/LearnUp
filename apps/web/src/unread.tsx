import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { api } from "./api";

// Checks every 30 seconds while the app is on screen, and at once when it comes back.
export function Unread() {
  const [n, setN] = useState(0);
  const { pathname } = useLocation(); // also check on each screen change
  useEffect(() => {
    const check = () =>
      document.visibilityState === "visible" &&
      api<{ read: boolean }[]>("/notifications").then(
        (list) => {
          const count = list.filter((x) => !x.read).length;
          setN((old) => {
            if (count > old) dispatchEvent(new Event("alerts-new"));
            return count;
          });
        },
        () => {},
      );
    check();
    const timer = setInterval(check, 30_000);
    document.addEventListener("visibilitychange", check);
    addEventListener("alerts-read", check);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
      removeEventListener("alerts-read", check);
    };
  }, [pathname]);
  return n ? (
    <span className="ml-1 rounded-full bg-amber px-2 text-navy" aria-label={`${n} unread`}>
      {n}
    </span>
  ) : null;
}
