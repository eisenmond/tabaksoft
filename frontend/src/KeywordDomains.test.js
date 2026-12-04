import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "./App";
import KeywordScan from "./KeywordScan";
import { AuthProvider } from "./auth/AuthProvider";

const checkedAt = "2026-12-04T10:15:00.000Z";
const source = "https://example.org/keywords";
const variant = (keyword, domain, available) => ({ keyword, domain, available, checkedAt: available == null ? null : checkedAt });
const oneWord = [
  { english: variant("Rent", "rent.ch", true), german: variant("Miete", "miete.ch", false), source },
  { english: variant("Hotel", "hotel.ch", null), german: variant("Hotel", "hotel.ch", null), source },
];
const twoWords = [
  { english: variant("Car rental", "carrental.ch", false), german: variant("Autovermietung", "autovermietung.ch", true), source },
];

function respond(data) {
  return Promise.resolve({ status: 200, ok: true, json: async () => ({ data }) });
}

const idleScan = {
  state: "idle", total: 5800, processed: 0, available: 0, unavailable: 0, unknown: 0,
  nextCheckAt: null, startedAt: null, updatedAt: null, message: null,
};
const totals = (pairs, englishAvailable, germanAvailable, bothAvailable, uncheckedNames) =>
  ({ pairs, englishAvailable, germanAvailable, bothAvailable, uncheckedNames });
function pageResult(items, counts, filteredTotal = items.length, page = 1) {
  return { items, totals: counts, page, pageSize: 50, filteredTotal };
}
async function openKeywords() {
  render(<AuthProvider><App /></AuthProvider>);
  userEvent.click(await screen.findByRole("button", { name: "Domain Hunter" }));
  userEvent.click(screen.getByRole("button", { name: "1-word domains" }));
}
function useMockApi(handle) {
  global.fetch = jest.fn((input, options) => {
    const url = new URL(input);
    if (url.pathname.endsWith("/auth/refresh")) return respond({ accessToken: "access", user: { id: "1", name: "Ada", role: "admin" } });
    if (url.pathname.endsWith("/domain-hunter/candidates")) return respond({ items: [], next: null, snapshotImportedAt: null });
    return respond(handle(url, options));
  });
}

test("opens both keyword modes, filters by counterpart availability and rechecks shared names", async () => {
  let checked = false;
  useMockApi((url, options) => {
    const {pathname, searchParams} = url;
    if (pathname.endsWith("/keyword-scan")) return idleScan;
    if (pathname.endsWith("/keywords") && searchParams.get("words") === "1") {
      const hotel = variant("Hotel", "hotel.ch", checked ? true : null);
      const rows = [oneWord[0], { english: hotel, german: hotel, source }];
      return pageResult(searchParams.get("filter") === "both" ? rows.slice(1) : rows,
        checked ? totals(2, 2, 1, 1, 0) : totals(2, 1, 0, 0, 1));
    }
    if (pathname.endsWith("/keywords") && searchParams.get("words") === "2") return pageResult(twoWords, totals(1, 0, 1, 0, 0));
    if (pathname.endsWith("/domain-hunter/check") && options.method === "POST" && options.body === JSON.stringify({ domain: "hotel.ch" })) {
      checked = true;
      return { domain: "hotel.ch", available: true, checkedAt };
    }
    throw new Error(`Unexpected request ${url}`);
  });

  await openKeywords();  expect(await screen.findByText("rent.ch")).toBeInTheDocument();
  expect(screen.getByText("English available").nextElementSibling).toHaveTextContent(/^1$/);
  expect(screen.getByText("German available").nextElementSibling).toHaveTextContent(/^0$/);
  expect(screen.getByText("Both available").nextElementSibling).toHaveTextContent(/^0$/);
  expect(screen.getByText("Unchecked names").nextElementSibling).toHaveTextContent(/^1$/);
  expect(screen.getByText("rent.ch").closest("td").querySelector("time")).toHaveAttribute("datetime", checkedAt);
  expect(screen.getAllByRole("link", { name: "example.org" })[0]).toHaveAttribute("href", source);

  userEvent.click(screen.getAllByRole("button", { name: "Check hotel.ch availability" })[0]);
  await screen.findByText("hotel.ch is available for registration.");
  await waitFor(() => expect(screen.getByText("Both available").nextElementSibling).toHaveTextContent(/^1$/));
  expect(screen.getByText("German available").nextElementSibling).toHaveTextContent(/^1$/);
  expect(screen.getByText("Unchecked names").nextElementSibling).toHaveTextContent(/^0$/);
  userEvent.selectOptions(screen.getByLabelText("Availability"), "both");
  await waitFor(() => expect(screen.queryByText("rent.ch")).toBeNull());
  await screen.findAllByText("hotel.ch");
  expect(screen.getAllByText("hotel.ch")).toHaveLength(2);

  userEvent.click(screen.getByRole("button", { name: "2-word domains" }));
  expect(await screen.findByText("Car rental")).toBeInTheDocument();
  expect(screen.getByText("Autovermietung")).toBeInTheDocument();
  userEvent.selectOptions(screen.getByLabelText("Availability"), "german");
  expect(await screen.findByText("autovermietung.ch")).toBeInTheDocument();
  expect(screen.getByText("Both available").nextElementSibling).toHaveTextContent(/^0$/);
});

test("scans the entire catalogue from a filtered page and resumes the same scan from either tab", async () => {
  const last = { english: variant("Fuel", "fuel.ch", true), german: variant("Treibstoff", "treibstoff.ch", true), source: null };
  const sample = Array.from({ length: 105 }, (_, i) => ({
    english: variant(`test${i}`, `test${i}.ch`, null),
    german: variant(`Beispiel${i}`, `beispiel${i}.ch`, null), source,
  }));
  sample[0] = oneWord[0];
  sample[50] = last;
  let scan = { ...idleScan };
  const operations = [];
  useMockApi(({pathname, searchParams}, {method = "GET"}) => {
    if (pathname.includes("/keyword-scan")) {
      if (method === "POST") {
        expect([...searchParams.keys()]).toHaveLength(0);
        operations.push(pathname);
        scan = { ...scan, state: pathname.endsWith("/pause") ? "paused" : "running", processed: 10,
          available: 2, unavailable: 8, startedAt: checkedAt, updatedAt: checkedAt };
      }
      return scan;
    }
    if (pathname.endsWith("/keywords")) {
      if (searchParams.get("words") === "2") return pageResult(twoWords, totals(1, 0, 1, 0, 0));
      if (searchParams.get("language") === "german") return pageResult(twoWords, totals(1, 0, 1, 0, 0));
      const counts = totals(105, 2, 1, 1, 206);
      if (searchParams.get("q") === "Treibstoff") return pageResult([last], counts);
      const page = Number(searchParams.get("page") || 1);
      return pageResult(sample.slice((page - 1) * 50, page * 50), counts, 105, page);
    }
    throw new Error(`Unexpected request ${pathname}`);
  });

  await openKeywords();
  await screen.findByText("rent.ch");
  const start = await screen.findByRole("button", {name: "Scan all domains"});
  expect(screen.getByText("Keyword pairs").nextElementSibling).toHaveTextContent("105");
  userEvent.click(screen.getByRole("button",{name:"Next"}));
  await screen.findByText("treibstoff.ch");
  expect(screen.getByText("Word combination")).toBeInTheDocument();
  const language = screen.getByRole("combobox", { name: /Count words in/ });
  expect(language).toHaveValue("english");
  userEvent.selectOptions(language, "german");
  expect(await screen.findByText("Autovermietung")).toBeInTheDocument();
  const latestListRequest = global.fetch.mock.calls.map(([url]) => new URL(url)).filter(url => url.pathname.endsWith("/keywords")).pop();
  expect(latestListRequest.searchParams.get("words")).toBe("1");
  expect(latestListRequest.searchParams.get("language")).toBe("german");
  expect(latestListRequest.searchParams.get("page")).toBe("1");
  userEvent.selectOptions(language, "english");
  await screen.findByText("rent.ch");
  userEvent.type(screen.getByRole("searchbox"), "Treibstoff");
  userEvent.click(screen.getByRole("button",{name:"Search",exact:true}));
  await waitFor(() => expect(global.fetch.mock.calls.some(([url]) => {
    const params = new URL(url).searchParams;
    return params.get("q") === "Treibstoff" && params.get("page") === "1";
  })).toBe(true));

  userEvent.click(start);
  const pause = await screen.findByRole("button", {name: "Pause scan"});
  expect(screen.getByRole("progressbar")).toHaveAttribute("value", "10");
  expect(screen.getByRole("progressbar")).toHaveAttribute("max", "5800");
  userEvent.click(pause);
  await screen.findByRole("button", {name: "Resume scan"});
  userEvent.click(screen.getByRole("button", {name:"2-word domains"}));
  userEvent.click(await screen.findByRole("button", {name:"Resume scan"}));
  await screen.findByRole("button", {name:"Pause scan"});
  expect(operations).toEqual(["/api/v1/domain-hunter/keyword-scan", "/api/v1/domain-hunter/keyword-scan/pause", "/api/v1/domain-hunter/keyword-scan"]);
});

test("keeps a failed scan action visible after refreshing the server status", async () => {
  let reads = 0;
  global.fetch = jest.fn(async (_, options) => {
    if (options.method === "POST") return {status: 503, ok: false, json: async () => ({error:{message:"The scan could not start."}})};
    reads += 1;
    return respond({ ...idleScan, total: reads > 1 ? 9000 : 5800 });
  });
  render(<KeywordScan onProgress={jest.fn()} />);
  const start = screen.getByRole("button", {name:"Scan all domains"});
  await waitFor(() => expect(start).toBeEnabled());
  userEvent.click(start);
  await screen.findByText(/9,000 distinct .ch names/);
  expect(screen.getByRole("alert")).toHaveTextContent("The scan could not start.");
  expect(start).toBeEnabled();
});

test("polls a scan already running on the server and reports completion without another click", async () => {
  jest.useFakeTimers();
  try {
    let completed = false;
    global.fetch = jest.fn(() => respond({...idleScan, state: completed ? "completed" : "running", total: 4,
      processed: completed ? 4 : 2, unavailable: completed ? 3 : 1, available: 1}));
    const onProgress = jest.fn();
    render(<KeywordScan onProgress={onProgress} />);
    await screen.findByRole("button", {name:"Pause scan"});
    completed = true;
    await act(async () => { jest.advanceTimersByTime(5000); });
    expect(screen.getByRole("button", {name:"Scan all domains again"})).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("value", "4");
    expect(onProgress).toHaveBeenCalledTimes(1);
  } finally {
    jest.useRealTimers();
  }
});
