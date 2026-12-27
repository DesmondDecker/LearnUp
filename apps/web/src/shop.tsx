import { useState } from "react";
import { useParams } from "react-router-dom";
import { photo } from "./extras";
import { api, native } from "./api";
import { Field, Form, State, useLoad, Auto } from "./ui";

const le = (c: number) => `Le ${(c / 100).toFixed(2)}`;
const fail = (e: Error) => alert(e.message);

export function ChildList({ id }: { id: string }) {
  const [lists, setLists] = useState<any[]>();
  const load = () => api(`/me/children/${id}/lists`).then(setLists, fail);
  return (
    <div>
      {!lists && <Auto run={load} />}
      {lists?.length === 0 && <p>No list published for this class yet.</p>}
      {lists?.map((l) => (
        <div key={l._id} className="mt-2">
          <h3 className="font-semibold">
            {l.term}: {l.done.filter((d: string) => l.items.some((i: any) => i._id === d)).length} of {l.items.length}{" "}
            bought
          </h3>
          {l.items.map((i: any) => (
            <label key={i._id} className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={l.done.includes(i._id)}
                onChange={(e) => {
                  const done = e.target.checked; // show the tick at once, undo if the save fails
                  setLists((all) =>
                    all?.map((x) =>
                      x._id === l._id
                        ? { ...x, done: done ? [...x.done, i._id] : x.done.filter((d: string) => d !== i._id) }
                        : x,
                    ),
                  );
                  api(`/me/children/${id}/lists/${l._id}/items/${i._id}`, "PUT", { done }).catch((x) => {
                    fail(x);
                    load();
                  });
                }}
              />
              {i.quantity} × {i.name}
              {i.price && `, about ${le(i.price)}`}
              {i.note && ` (${i.note})`}
            </label>
          ))}
          {!native && (
            <button className="underline" onClick={() => window.print()}>
              Print
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

export function Shop() {
  const products = useLoad<any[]>("/products"),
    orders = useLoad<any[]>("/orders/mine"),
    kids = useLoad<any[]>("/me/children");
  const [basket, setBasket] = useState<Record<string, number>>({});
  const chosen = products.data?.filter((p) => basket[p._id]) ?? [];
  return (
    <>
      <h1 className="text-2xl font-bold">School shop</h1>
      <State {...products} retry={products.load} />
      {products.data?.length === 0 && <p>No items on sale yet.</p>}
      {products.data?.map((p) => (
        <div key={p._id} className="card flex items-center justify-between gap-2">
          <span>
            {p.image && (
              <img src={photo(p.image)} alt="" loading="lazy" className="h-16 w-16 rounded-lg object-cover" />
            )}
            {p.name}
            <br />
            <small>
              {p.category}, {le(p.price)}
              {!p.stock && ", out of stock"}
            </small>
          </span>
          <input
            aria-label={`Quantity of ${p.name}`}
            className="input !w-20"
            type="number"
            min="0"
            max={p.stock}
            value={basket[p._id] ?? ""}
            onChange={(e) => setBasket({ ...basket, [p._id]: Number(e.target.value) })}
          />
        </div>
      ))}
      {chosen.length > 0 && !!kids.data?.length && (
        <Form
          submit={`Place order, ${le(chosen.reduce((t, p) => t + p.price * basket[p._id], 0))}`}
          action={async (d) => {
            await api("/orders", "POST", {
              ...d,
              items: chosen.map((p) => ({ productId: p._id, quantity: basket[p._id] })),
            });
            setBasket({});
            await Promise.all([orders.load(), products.load()]);
          }}
        >
          <p>You pay when you collect or receive the order.</p>
          <label className="block text-sm">
            For
            <select className="input" name="studentId">
              {kids.data.map((c) => (
                <option key={c.student._id} value={c.student._id}>
                  {c.student.fullName}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm">
            How to get it
            <select className="input" name="fulfilment">
              <option value="collection">Collection</option>
              <option value="delivery">Delivery</option>
            </select>
          </label>
          <Field label="Delivery address (for delivery)" name="address" required={false} />
        </Form>
      )}
      {!!orders.data?.length && <h2 className="text-xl font-semibold">My orders</h2>}
      {orders.data?.map((o) => (
        <div key={o._id} className="card">
          {o.items.map((i: any) => `${i.quantity} × ${i.name}`).join(", ")}. {le(o.total)}, {o.status.replace("_", " ")}
          {o.status === "placed" && (
            <button
              className="ml-2 underline"
              onClick={() => api(`/orders/${o._id}/cancel`, "POST").then(orders.load, fail)}
            >
              Cancel order
            </button>
          )}
          {o.status === "completed" && (
            <button
              className="ml-2 underline"
              onClick={() => api(`/orders/${o._id}/return`, "POST").then(orders.load, fail)}
            >
              Request return
            </button>
          )}
        </div>
      ))}
    </>
  );
}

export function SchoolLists() {
  const { id } = useParams(),
    base = `/schools/${id}/lists`;
  const { data, error, load } = useLoad<any>(base);
  const send = (path: string, method: string, body?: unknown) => api(base + path, method, body).then(load);
  return (
    <>
      <h1 className="text-2xl font-bold">Term requirement lists</h1>
      <State data={data} error={error} retry={load} />
      {data &&
        (data.classes.length === 0 ? (
          <p>Create a class first.</p>
        ) : (
          <Form submit="Create list" action={(d) => send("", "POST", d)}>
            <label className="block text-sm">
              Class
              <select className="input" name="classId">
                {data.classes.map((c: any) => (
                  <option key={c._id} value={c._id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <Field label="Term" name="term" />
          </Form>
        ))}
      {data?.lists.map((l: any) => (
        <div key={l._id} className="card space-y-2">
          <h2 className="font-semibold">
            {data.classes.find((c: any) => c._id === l.classId)?.name}, {l.term} ({l.status})
          </h2>
          {l.items.map((i: any) => (
            <p key={i._id}>
              {i.quantity} × {i.name}{" "}
              {l.status !== "archived" && (
                <button className="underline" onClick={() => send(`/${l._id}/items/${i._id}`, "DELETE").catch(fail)}>
                  Remove
                </button>
              )}
            </p>
          ))}
          {l.status !== "archived" && (
            <>
              <Form
                submit="Add item"
                action={(d) =>
                  send(`/${l._id}/items`, "POST", Object.fromEntries(Object.entries(d).filter(([, v]) => v)))
                }
              >
                <Field label="Item" name="name" />
                <Field label="Quantity" name="quantity" type="number" />
                <Field label="Estimated price (Le)" name="price" type="number" step="0.01" required={false} />
                <Field label="Note" name="note" required={false} />
                <label className="block text-sm">
                  Matching shop item
                  <select className="input" name="productId">
                    <option value="">None</option>
                    {data.products.map((p: any) => (
                      <option key={p._id} value={p._id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
              </Form>
              <button
                className="btn mr-2"
                onClick={() =>
                  send(`/${l._id}/status`, "POST", { status: l.status === "draft" ? "published" : "archived" }).catch(
                    fail,
                  )
                }
              >
                {l.status === "draft" ? "Publish" : "Archive"}
              </button>
            </>
          )}
        </div>
      ))}
    </>
  );
}

export function ShopAdmin() {
  const { data, error, load } = useLoad<any[]>("/platform/orders");
  return (
    <>
      <h2 className="text-xl font-semibold">Add shop item</h2>
      <Form
        submit="Add item"
        action={(d) => api("/platform/products", "POST", Object.fromEntries(Object.entries(d).filter(([, v]) => v)))}
      >
        <Field label="Name" name="name" />
        <Field label="Category" name="category" />
        <Field label="Price (Le)" name="price" type="number" step="0.01" />
        <Field label="Stock" name="stock" type="number" />
        <Field label="Supplier" name="supplier" required={false} />
        <Field label="Commission %" name="commissionPct" type="number" required={false} />
      </Form>
      <Restock />
      <EditItem />
      <h2 className="text-xl font-semibold">Open orders</h2>
      <State data={data} error={error} retry={load} />
      {data?.map((o) => (
        <div key={o._id} className="card">
          {o.userId.name}, {o.userId.phone}: {o.items.map((i: any) => `${i.quantity} × ${i.name}`).join(", ")}.{" "}
          {o.fulfilment} {o.address}. {o.status}
          <div>
            {(o.status === "return_requested"
              ? ["returned", "completed"]
              : ["ready", "completed", "cancelled"].filter((s) => s !== o.status)
            ).map((s) => (
              <button
                key={s}
                className="mr-3 underline"
                onClick={() => api(`/platform/orders/${o._id}/status`, "POST", { status: s }).then(load, fail)}
              >
                Mark {s}
              </button>
            ))}
          </div>
        </div>
      ))}
    </>
  );
}

function Restock() {
  const { data, load } = useLoad<any[]>("/products");
  return !data?.length ? null : (
    <Form
      submit="Add stock"
      action={async ({ pid, quantity }) => {
        await api(`/platform/products/${pid}/restock`, "POST", { quantity });
        await load();
      }}
    >
      <label className="block text-sm">
        Item
        <select className="input" name="pid">
          {data.map((p) => (
            <option key={p._id} value={p._id}>
              {p.name} ({p.stock} left)
            </option>
          ))}
        </select>
      </label>
      <Field label="Quantity received" name="quantity" type="number" />
    </Form>
  );
}

function EditItem() {
  const { data, load } = useLoad<any[]>("/products");
  return !data?.length ? null : (
    <Form
      submit="Update item"
      action={async ({ pid, ...d }) => {
        await api(`/platform/products/${pid}`, "PATCH", Object.fromEntries(Object.entries(d).filter(([, v]) => v)));
        await load();
      }}
    >
      <label className="block text-sm">
        Item
        <select className="input" name="pid">
          {data.map((p) => (
            <option key={p._id} value={p._id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <Field label="New name" name="name" required={false} />
      <Field label="New price (Le)" name="price" type="number" step="0.01" required={false} />
    </Form>
  );
}
