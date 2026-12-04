import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "./App";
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

test("opens both keyword modes, filters by counterpart availability and rechecks shared names", async () => {
  global.fetch = jest.fn((url, options) => {
    if (url.endsWith("/auth/refresh")) return respond({ accessToken: "access", user: { id: "1", name: "Ada", role: "admin" } });
    if (url.includes("/domain-hunter/candidates?")) return respond({ items: [], next: null, snapshotImportedAt: null });
    if (url.endsWith("/keywords?words=1")) return respond({ items: oneWord });
    if (url.endsWith("/keywords?words=2")) return respond({ items: twoWords });
    if (url.endsWith("/domain-hunter/check") && options.method === "POST" && options.body === JSON.stringify({ domain: "hotel.ch" })) {
      return respond({ domain: "hotel.ch", available: true, checkedAt });
    }
    throw new Error(`Unexpected request ${url}`);
  });

  render(<AuthProvider><App /></AuthProvider>);
  userEvent.click(await screen.findByRole("button", { name: "Domain Hunter" }));
  userEvent.click(screen.getByRole("button", { name: "1-word domains" }));
  expect(await screen.findByText("rent.ch")).toBeInTheDocument();
  expect(screen.getByText("English available").nextElementSibling).toHaveTextContent(/^1$/);
  expect(screen.getByText("German available").nextElementSibling).toHaveTextContent(/^0$/);
  expect(screen.getByText("Both available").nextElementSibling).toHaveTextContent(/^0$/);
  expect(screen.getByText("Unchecked names").nextElementSibling).toHaveTextContent(/^1$/);
  expect(screen.getByText("rent.ch").closest("td").querySelector("time")).toHaveAttribute("datetime", checkedAt);
  expect(screen.getAllByRole("link", { name: "example.org" })[0]).toHaveAttribute("href", source);

  userEvent.click(screen.getAllByRole("button", { name: "Check hotel.ch availability" })[0]);
  await screen.findByText("hotel.ch is available for registration.");
  expect(screen.getByText("Both available").nextElementSibling).toHaveTextContent(/^1$/);
  expect(screen.getByText("German available").nextElementSibling).toHaveTextContent(/^1$/);
  expect(screen.getByText("Unchecked names").nextElementSibling).toHaveTextContent(/^0$/);
  userEvent.selectOptions(screen.getByLabelText("Availability"), "both");
  expect(screen.queryByText("rent.ch")).toBeNull();
  expect(screen.getAllByText("hotel.ch")).toHaveLength(2);

  userEvent.click(screen.getByRole("button", { name: "2-word domains" }));
  expect(await screen.findByText("Car rental")).toBeInTheDocument();
  expect(screen.getByText("Autovermietung")).toBeInTheDocument();
  userEvent.selectOptions(screen.getByLabelText("Availability"), "german");
  expect(screen.getByText("autovermietung.ch")).toBeInTheDocument();
  expect(screen.getByText("Both available").nextElementSibling).toHaveTextContent(/^0$/);
});
