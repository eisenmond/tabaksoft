import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AuthProvider } from "./auth/AuthProvider";
import App from "./App";
import KeywordScan from "./KeywordScan";

const checkedAt = "2026-12-04T10:15:00.000Z";
const retryAt = "2026-12-04T10:30:00.000Z";
const source = { name: "German dictionary", url: "https://example.org/deutsch", version: "2026.1" };
const word = (value, status) => ({ word: value, domain: value.toLowerCase() + ".ch", status, checkedAt: status === "pending" ? null : checkedAt });

test("opens the German dictionary, browses checks and resumes the same registry scan after returning", async () => {
  const operations = [];
  const queries = [];
  let scan = { state: "idle", total: 92000, processed: 0, available: 0, unavailable: 0, unknown: 0,
    startedAt: null, updatedAt: null, nextCheckAt: null, message: "" };
  global.fetch = jest.fn(async (input, { method = "GET" }) => {
    const { pathname, searchParams } = new URL(input);
    let data;
    if (pathname.endsWith("/auth/refresh")) data = { accessToken: "test", user: { id: "1", name: "Admin fixture", role: "admin" } };
    else if (pathname.endsWith("/candidates")) data = { items: [], next: null, snapshotImportedAt: null };
    else if (pathname.includes("/german-dictionary/scan")) {
      if (method === "POST") {
        operations.push(pathname);
        scan = { ...scan, state: pathname.endsWith("/pause") ? "paused" : "running", processed: 3, available: 1, unavailable: 1, unknown: 1,
          updatedAt: checkedAt, startedAt: checkedAt, nextCheckAt: retryAt, message: "Registry cooldown." };
      }
      data = scan;
    } else if (pathname.endsWith("/german-dictionary")) {
      const prefix = searchParams.get("prefix"), filter = searchParams.get("filter"), after = searchParams.get("after");
      queries.push({ prefix, filter, after });
      let items = [word("Aal", "pending")], next = "aal";
      if (after) { items = [word("Abend", "unavailable")]; next = null; }
      if (prefix === "z" || filter === "available") { items = [word("Zügel", "available")]; next = null; }
      data = { items, next, total: scan.total, source };
    } else throw new Error("Unexpected request " + pathname);
    return { status: 200, ok: true, json: async () => ({ data }) };
  });

  render(<AuthProvider><App /></AuthProvider>);
  userEvent.click(await screen.findByRole("button", { name: "Domain Hunter" }));
  userEvent.click(screen.getByRole("button", { name: "German dictionary" }));
  expect(await screen.findByText("aal.ch")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: /German dictionary/ })).toHaveAttribute("href", source.url);
  expect(screen.getByText(/2026\.1/)).toBeInTheDocument();
  userEvent.click(screen.getByRole("button", { name: "Next" }));
  expect(await screen.findByText("abend.ch")).toBeInTheDocument();
  expect(screen.getByRole("row", { name: /abend.ch/i }).querySelector("time")).toHaveAttribute("datetime", checkedAt);
  userEvent.click(screen.getByRole("button", { name: "Previous" }));
  await screen.findByText("aal.ch");
  userEvent.type(screen.getByRole("searchbox"), "z");
  userEvent.click(screen.getByRole("button", {name: "Search"}));
  await screen.findByText("zügel.ch");
  userEvent.selectOptions(screen.getByRole("combobox", { name: /Availability/ }), "available");
  await waitFor(() => expect(queries).toContainEqual({prefix:"z", filter:"available", after:""}));

  const scanPanel = screen.getByRole("region", { name: "German dictionary scan" });
  userEvent.click(within(scanPanel).getByRole("button", { name: "Scan German dictionary" }));
  const pause = await within(scanPanel).findByRole("button", { name: "Pause scan" });
  expect(within(scanPanel).getByRole("progressbar")).toHaveAttribute("value", "3");
  expect(scanPanel).toHaveTextContent("91,997 pending");
  expect(scanPanel).toHaveTextContent("1 available");
  expect(within(scanPanel).getByRole("status").querySelector("time")).toHaveAttribute("datetime",retryAt);
  userEvent.click(pause);
  await within(scanPanel).findByRole("button", { name: "Resume scan" });
  userEvent.click(screen.getByRole("button", { name: "3-character domains" }));
  userEvent.click(screen.getByRole("button", { name: "German dictionary" }));
  userEvent.click(await screen.findByRole("button", { name: "Resume scan" }));
  await screen.findByRole("button", { name: "Pause scan" });
  expect(operations).toEqual(["/api/v1/domain-hunter/german-dictionary/scan","/api/v1/domain-hunter/german-dictionary/scan/pause","/api/v1/domain-hunter/german-dictionary/scan"]);
});

test("refreshes a visible running dictionary every second without overlapping status requests", async () => {
  jest.useFakeTimers();
  let hidden = false;
  const visibility = jest.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
  const tick = (time) => act(async () => { jest.advanceTimersByTime(time); });
  const changeVisibility = (value) => act(async () => {
    hidden = value;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  const response = processed => ({
    status: 200, ok: true, json: async () => ({ data: {
      state: processed === 4 ? "completed" : "running", total: 4, processed,
      available: processed, unavailable: 0, unknown: 0, startedAt: checkedAt, updatedAt: checkedAt,
      nextCheckAt: null, message: "",
    } }),
  });
  let finish;
  global.fetch = jest.fn()
    .mockResolvedValueOnce(response(1))
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockResolvedValue(response(4));
  try {
    await act(async () => { render(<KeywordScan dictionary onProgress={jest.fn()} />); });
    expect(screen.getByRole("progressbar")).toHaveAttribute("value", "1");
    await tick(999);
    expect(global.fetch).toHaveBeenCalledTimes(1);
    await tick(1);
    expect(global.fetch).toHaveBeenCalledTimes(2);
    await tick(4000);
    await changeVisibility(true);
    await changeVisibility(false);
    expect(global.fetch).toHaveBeenCalledTimes(2);
    await changeVisibility(true);
    await act(async () => { finish(response(2)); });
    await tick(8000);
    expect(global.fetch).toHaveBeenCalledTimes(2);
    await changeVisibility(false);
    expect(screen.getByRole("progressbar")).toHaveAttribute("value", "4");
    await tick(1000);
    expect(global.fetch).toHaveBeenCalledTimes(3);
  } finally {
    visibility.mockRestore();
    jest.useRealTimers();
  }
});

test("browses checked names while a running scan refreshes the current page", async () => {
  jest.useFakeTimers();
  const tick = time => act(async () => { jest.advanceTimersByTime(time); });
  const response = data => ({ status: 200, ok: true, json: async () => ({ data }) });
  let processed = 20;
  let finishRefresh;
  const pageRequests = [];
  global.fetch = jest.fn(async (input, options) => {
    const { pathname, searchParams } = new URL(input);
    if (pathname.endsWith("/auth/refresh")) return response({ accessToken: "test", user: { id: "1", name: "Admin fixture", role: "admin" } });
    if (pathname.endsWith("/candidates")) return response({ items: [], next: null, snapshotImportedAt: null });
    if (pathname.endsWith("/german-dictionary/scan")) return response({ state: "running", total: 100, processed: processed++, available: 3, unknown: 1, unavailable: processed - 5, startedAt: checkedAt, updatedAt: checkedAt, message: "" });
    const filter = searchParams.get("filter"), after = searchParams.get("after");
    pageRequests.push({filter, after, signal: options.signal});
    const rows = {total: 100, source, next: null, items: [word("Aal","available")]};
    if (filter !== "checked") return response(rows);
    if (after) return response({...rows, items:[word("Zügel","unknown")]});
    if (pageRequests.filter(r => r.filter === "checked" && !r.after).length > 1) {
      return new Promise(resolve => { finishRefresh = () => resolve(response(rows)); });
    }
    return response({...rows, next:"aal"});
  });
  try {
    await act(async () => {render(<AuthProvider><App /></AuthProvider>);});
    await act(async () => {userEvent.click(screen.getByRole("button", {name:"Domain Hunter"}));});
    await act(async () => {userEvent.click(screen.getByRole("button", {name:"German dictionary"}));});
    await act(async () => {userEvent.selectOptions(screen.getByRole("combobox", {name:/Availability/}), "checked");});
    expect(screen.getByText("aal.ch")).toBeInTheDocument();
    await tick(1000);
    await tick(1000);
    expect(finishRefresh).toBeDefined();
    expect(pageRequests.filter(r => r.filter === "checked" && !r.after)).toHaveLength(2);
    expect(pageRequests.at(-1).signal.aborted).toBe(false);
    expect(screen.getByText("aal.ch")).toBeInTheDocument();
    expect(screen.getByRole("button", {name:"Next"})).toBeEnabled();
    await act(async () => {userEvent.click(screen.getByRole("button", {name:"Next"}));});
    await act(async () => {finishRefresh();});
    expect(screen.getByText("zügel.ch")).toBeInTheDocument();
    expect(screen.getByRole("combobox",{ name:/Availability/ })).toHaveValue("checked");
    expect(within(screen.getByRole("row",{name:/zügel.ch/i})).getByText("Unresolved")).toBeInTheDocument();
  } finally {
    jest.useRealTimers();
  }
});
