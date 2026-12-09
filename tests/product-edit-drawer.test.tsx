// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const { refresh, publish, remove, setPrice, upload, toastError, toastSuccess, toastInfo } = vi.hoisted(() => ({
  refresh: vi.fn(), publish: vi.fn(), remove: vi.fn(), setPrice: vi.fn(), upload: vi.fn(), toastError: vi.fn(), toastSuccess: vi.fn(), toastInfo: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("sonner", () => ({ toast: { error: toastError, success: toastSuccess, info: toastInfo } }));
vi.mock("@/features/orders/product-content-actions", () => ({ publishProductContent: publish, removeFromStore: remove, setProductPrice: setPrice }));
vi.mock("@/features/orders/product-image-upload", () => ({ uploadProductImage: upload }));

import { ProductEditDrawer } from "@/features/orders/product-edit-drawer";
import type { StockRow } from "@/features/orders/stock";
import { StockView } from "@/features/orders/stock-view";

const row: StockRow = {
  sizeId: 12, product: "Ube Jam Extreme", imsName: "Ube Jam Extreme", size: "250g Container", image: "https://files.example/jam.png", hasShopImage: true, price: 250, description: "Sweet ube.", marker: null,
  inStock: 40, reserved: 4, available: 36, shows: "In stock", orders: [],
};

beforeEach(() => {
  publish.mockResolvedValue({ ok: true });
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:preview", revokeObjectURL: () => {} }));
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const open = () => render(<ProductEditDrawer row={row} onClose={vi.fn()} />);

it("opens as a centred modal dialog titled Edit product, not a side drawer", () => {
  open();
  const dialog = screen.getByRole("dialog", { name: "Edit product" });
  expect(dialog.className).toContain("top-[50%]");
  expect(within(dialog).getByLabelText("Shop name")).toBeTruthy();
});

it("shows the shop name as editable, the IMS name for reference, and the stock figures as disabled fields", () => {
  open();
  const name = screen.getByLabelText("Shop name") as HTMLInputElement;
  // Empty means the IMS name, which shows as the placeholder and the hint.
  expect(name.value).toBe("");
  expect(name.placeholder).toBe("Ube Jam Extreme");
  expect(name.disabled).toBe(false);
  expect(screen.getByText(/IMS name: Ube Jam Extreme · 250g Container/)).toBeTruthy();
  for (const [label, value] of [["In stock", "40"], ["Reserved", "4"], ["Available online", "36"]]) {
    const field = screen.getByLabelText(label) as HTMLInputElement;
    expect(field.value).toBe(value);
    expect(field.disabled).toBe(true);
  }
});

it("starts with the published description and lets Staff change it", () => {
  open();
  const description = screen.getByLabelText("Description") as HTMLTextAreaElement;
  expect(description.value).toBe("Sweet ube.");
  expect(description.disabled).toBe(false);
});

it("Cancel closes without saving anything", () => {
  const onClose = vi.fn();
  render(<ProductEditDrawer row={row} onClose={onClose} />);
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(onClose).toHaveBeenCalled();
  expect(publish).not.toHaveBeenCalled();
});

it("asks to confirm before publishing, then sends the description and says it is published", async () => {
  open();
  fireEvent.change(screen.getByLabelText("Description"), { target: { value: "Fresh ube jam." } });
  fireEvent.click(screen.getByRole("button", { name: "Publish to store" }));
  expect(publish).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole("button", { name: "Publish" }));
  await waitFor(() => expect(publish).toHaveBeenCalledWith(12, "Fresh ube jam.", null, ""));
  await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith("Published to the store."));
  expect(refresh).toHaveBeenCalled();
});

it("refuses to publish without an image: says so under Image and never opens the confirm", () => {
  render(<ProductEditDrawer row={{ ...row, image: null, hasShopImage: false }} onClose={vi.fn()} />);
  expect(screen.getByRole("button", { name: "Upload image" })).toBeTruthy();
  expect(document.querySelector("img[data-default-image]")?.getAttribute("src")).toBe("/images/brand/default-product.png");
  fireEvent.click(screen.getByRole("button", { name: "Publish to store" }));
  expect(screen.getByRole("alert").textContent).toBe("Add an image before publishing. The shop shows a product only once it has one.");
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(publish).not.toHaveBeenCalled();
});

it("labels an IMS image as not on the shop and still asks for an upload before publishing", () => {
  render(<ProductEditDrawer row={{ ...row, hasShopImage: false }} onClose={vi.fn()} />);
  expect(screen.getByText(/IMS image, not on the shop/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Publish to store" }));
  expect(screen.getByRole("alert").textContent).toContain("Add an image before publishing");
  expect(publish).not.toHaveBeenCalled();
});

it("publishes once an image is uploaded, and says the price is still needed when there is none", async () => {
  upload.mockResolvedValue({ ok: true, reference: "ref-2" });
  render(<ProductEditDrawer row={{ ...row, image: null, hasShopImage: false, price: null }} onClose={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Publish to store" }));
  fireEvent.change(screen.getByLabelText("Product image"), { target: { files: [new File(["x"], "jam.png", { type: "image/png" })] } });
  await screen.findByAltText("New image preview");
  expect(document.querySelector("img[data-default-image]")).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Publish to store" }));
  fireEvent.click(await screen.findByRole("button", { name: "Publish" }));
  await waitFor(() => expect(publish).toHaveBeenCalledWith(12, "Sweet ube.", "ref-2", ""));
  await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith("Published. It shows on the shop once a Manager sets the price."));
});

it("uploads a chosen image, previews it, and publishes its reference", async () => {
  upload.mockResolvedValue({ ok: true, reference: "ref-1" });
  open();
  const file = new File(["x"], "jam.png", { type: "image/png" });
  fireEvent.change(screen.getByLabelText("Product image"), { target: { files: [file] } });
  await waitFor(() => expect(upload).toHaveBeenCalledWith(file));
  expect((await screen.findByAltText("New image preview") as HTMLImageElement).src).toBe("blob:preview");
  fireEvent.click(screen.getByRole("button", { name: "Publish to store" }));
  fireEvent.click(await screen.findByRole("button", { name: "Publish" }));
  await waitFor(() => expect(publish).toHaveBeenCalledWith(12, "Sweet ube.", "ref-1", ""));
});

it("says why an image was refused and keeps Publish possible without it", async () => {
  upload.mockResolvedValue({ ok: false, reason: "Choose a JPG or PNG image." });
  open();
  fireEvent.change(screen.getByLabelText("Product image"), { target: { files: [new File(["x"], "a.gif", { type: "image/gif" })] } });
  expect(await screen.findByText("Choose a JPG or PNG image.")).toBeTruthy();
  expect(screen.queryByAltText("New image preview")).toBeNull();
});

it("tells Staff why a refused publish did not go through", async () => {
  publish.mockResolvedValue({ ok: false, reason: "Your Role can only view shop work." });
  open();
  fireEvent.click(screen.getByRole("button", { name: "Publish to store" }));
  fireEvent.click(await screen.findByRole("button", { name: "Publish" }));
  await waitFor(() => expect(toastError).toHaveBeenCalledWith("Your Role can only view shop work."));
});

it("removes a product on the shop from the store after a confirm, then closes", async () => {
  remove.mockResolvedValue({ ok: true });
  const onClose = vi.fn();
  render(<ProductEditDrawer row={row} onClose={onClose} />);
  fireEvent.click(screen.getByRole("button", { name: "Remove from store" }));
  expect(remove).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
  await waitFor(() => expect(remove).toHaveBeenCalledWith(12));
  await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith("Removed from the store."));
  expect(onClose).toHaveBeenCalled();
});

it("tells Staff why a refused removal did not go through, and keeps the drawer open", async () => {
  remove.mockResolvedValue({ ok: false, reason: "That product is already off the shop." });
  const onClose = vi.fn();
  render(<ProductEditDrawer row={row} onClose={onClose} />);
  fireEvent.click(screen.getByRole("button", { name: "Remove from store" }));
  fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
  await waitFor(() => expect(toastError).toHaveBeenCalledWith("That product is already off the shop."));
  expect(onClose).not.toHaveBeenCalled();
});

it.each([
  ["Removed from store", { kind: "removed" as const }],
  ["Not on shop", { kind: "not-on-shop" as const, missing: ["price" as const] }],
  ["Discontinued", { kind: "discontinued" as const }],
])("offers no Remove from store for a product that is %s", (_, marker) => {
  render(<ProductEditDrawer row={{ ...row, marker }} onClose={vi.fn()} />);
  expect(screen.queryByRole("button", { name: "Remove from store" })).toBeNull();
});

it("publishing a removed product puts it back on the store", async () => {
  render(<ProductEditDrawer row={{ ...row, marker: { kind: "removed" } }} onClose={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Publish to store" }));
  expect(await screen.findByText("Put it back on the store?")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Publish" }));
  await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith("Back on the store."));
});

it("labels a removed product on the stock list", () => {
  render(<StockView page={{ hasStock: true, summary: { sizes: 0, soldOut: 0, reserved: 4, low: 0 }, rows: [{ ...row, marker: { kind: "removed" } }] }} canEdit />);
  fireEvent.click(screen.getByRole("tab", { name: /All sizes/ }));
  expect(screen.getByText("Removed from store")).toBeTruthy();
});

const page = { hasStock: true, summary: { sizes: 1, soldOut: 0, reserved: 4, low: 0 }, rows: [row] };

const openMenu = async (name = "Actions for Ube Jam Extreme · 250g Container") => {
  const trigger = screen.getByRole("button", { name });
  fireEvent.keyDown(trigger, { key: "Enter" });
  return screen.findByRole("menu");
};

it("opens Edit from the row's ⋮ menu for Staff, and shows no menu to a read-only Role", async () => {
  const { unmount } = render(<StockView page={page} canEdit />);
  fireEvent.click(within(await openMenu()).getByRole("menuitem", { name: "Edit" }));
  expect(screen.getByRole("dialog", { name: "Edit product" })).toBeTruthy();
  unmount();
  render(<StockView page={page} canEdit={false} />);
  expect(screen.queryByRole("button", { name: /^Actions for / })).toBeNull();
});

it("publishes from the ⋮ menu after a confirm, waiting for the server, without opening the row", async () => {
  render(<StockView page={{ ...page, rows: [{ ...row, product: "Ube Jam Deluxe" }] }} canEdit />);
  fireEvent.click(within(await openMenu("Actions for Ube Jam Deluxe · 250g Container")).getByRole("menuitem", { name: "Publish to store" }));
  const confirm = await screen.findByRole("alertdialog", { name: "Publish to the store?" });
  expect(publish).not.toHaveBeenCalled();
  fireEvent.click(within(confirm).getByRole("button", { name: "Publish" }));
  await waitFor(() => expect(publish).toHaveBeenCalledWith(12, "Sweet ube.", null, "Ube Jam Deluxe"));
  expect(screen.queryByRole("dialog", { name: "Edit product" })).toBeNull();
});

it("removes from the ⋮ menu after a confirm, and refuses with the server's reason", async () => {
  remove.mockResolvedValue({ ok: false, reason: "The shop could not be reached." });
  render(<StockView page={page} canEdit />);
  fireEvent.click(within(await openMenu()).getByRole("menuitem", { name: "Remove from store" }));
  fireEvent.click(within(await screen.findByRole("alertdialog", { name: "Remove from the store?" })).getByRole("button", { name: "Remove" }));
  await waitFor(() => expect(remove).toHaveBeenCalledWith(12));
  await waitFor(() => expect(toastError).toHaveBeenCalledWith("The shop could not be reached."));
});

it("offers Publish only once the product has a shop image, and Remove only while it is on the shop", async () => {
  render(<StockView page={{ ...page, rows: [{ ...row, hasShopImage: false, marker: { kind: "removed" } }] }} canEdit />);
  fireEvent.click(screen.getByRole("tab", { name: /All sizes/ }));
  const menu = await openMenu();
  expect(within(menu).getByRole("menuitem", { name: /Put back on store/ }).getAttribute("aria-disabled")).toBe("true");
  expect(within(menu).queryByRole("menuitem", { name: "Remove from store" })).toBeNull();
});

it("publishes CREOMS's own shop name, and starts from it when one is set", async () => {
  render(<ProductEditDrawer row={{ ...row, product: "Ube Jam Deluxe" }} onClose={vi.fn()} />);
  const name = screen.getByLabelText("Shop name") as HTMLInputElement;
  expect(name.value).toBe("Ube Jam Deluxe");
  fireEvent.change(name, { target: { value: "Ube Jam Supreme" } });
  fireEvent.click(screen.getByRole("button", { name: "Publish to store" }));
  fireEvent.click(await screen.findByRole("button", { name: "Publish" }));
  await waitFor(() => expect(publish).toHaveBeenCalledWith(12, "Sweet ube.", null, "Ube Jam Supreme"));
});

it("lets a Manager set the shop price on its own confirm, waiting for the server", async () => {
  let answer: (value: { ok: true }) => void = () => {};
  setPrice.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
  render(<ProductEditDrawer row={row} canPrice onClose={vi.fn()} />);
  const price = screen.getByLabelText("Shop price in pesos") as HTMLInputElement;
  expect(price.value).toBe("250.00");
  // Unchanged: nothing to set.
  expect((screen.getByRole("button", { name: "Set price" }) as HTMLButtonElement).disabled).toBe(true);
  expect(price.inputMode).toBe("decimal");
  fireEvent.change(price, { target: { value: "27x5" } });
  expect(price.value).toBe("275");
  fireEvent.click(screen.getByRole("button", { name: "Set price" }));
  expect(setPrice).not.toHaveBeenCalled();
  await screen.findByRole("alertdialog");
  fireEvent.click(screen.getAllByRole("button", { name: "Set price" }).at(-1)!);
  await waitFor(() => expect(setPrice).toHaveBeenCalledWith(12, "275"));
  // Money is never optimistic: the dialog spins until the server answers.
  expect(await screen.findByText("Saving…")).toBeTruthy();
  expect(toastSuccess).not.toHaveBeenCalled();
  answer({ ok: true });
  await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith("Shop price set."));
});

it("shows Staff the price read-only with Request approval, which needs a suggested price and a reason", async () => {
  setPrice.mockResolvedValue({ ok: false, reason: "Waiting for approval", approvalId: "a1" });
  render(<ProductEditDrawer row={row} onClose={vi.fn()} />);
  expect(screen.queryByRole("button", { name: "Set price" })).toBeNull();
  expect((screen.getByLabelText("Shop price") as HTMLInputElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Request approval…" }));
  const send = await screen.findByRole("button", { name: "Send request" }) as HTMLButtonElement;
  expect(send.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("Shop price in pesos"), { target: { value: "300" } });
  fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Supplier cost went up." } });
  expect(send.disabled).toBe(false);
  fireEvent.click(send);
  await waitFor(() => expect(setPrice).toHaveBeenCalledWith(12, "300", "Supplier cost went up."));
  await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith("Sent to a Manager. The price changes once they approve."));
});

it("says why a price was refused and keeps the price on screen", async () => {
  setPrice.mockResolvedValue({ ok: false, reason: "Your Role can only view shop work." });
  render(<ProductEditDrawer row={row} canPrice onClose={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("Shop price in pesos"), { target: { value: "260" } });
  fireEvent.click(screen.getByRole("button", { name: "Set price" }));
  await screen.findByRole("alertdialog");
  fireEvent.click(screen.getAllByRole("button", { name: "Set price" }).at(-1)!);
  await waitFor(() => expect(toastError).toHaveBeenCalledWith("Your Role can only view shop work."));
});
