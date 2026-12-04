import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AuthProvider } from "./auth/AuthProvider";
import App from "./App";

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
