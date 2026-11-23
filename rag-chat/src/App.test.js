import { render, screen } from "@testing-library/react";
import App from "./App";

test("renders Krowten Academic RAG Workbench header and initial walkthrough", () => {
  render(<App />);
  const brandElements = screen.getAllByText(/Krowten/i);
  expect(brandElements.length).toBeGreaterThan(0);
  const stageElements = screen.getAllByText(/Stage-2 Reranker/i);
  expect(stageElements.length).toBeGreaterThan(0);
});
