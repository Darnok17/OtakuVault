"use client";

import { Component, type ReactNode } from "react";

// The fallback chain's second step (docs/theme-worlds/PLAN.md §2.3): a theme's experience that
// throws while drawing is replaced by the web experience, the original world, rather than taking
// the page down. WorldShell keys it per experience, so a theme switch gets a fresh try.
export default class ExperienceBoundary extends Component<{ onError: (e: unknown) => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: unknown) {
    console.error("world experience failed, falling back to the web", error);
    this.props.onError(error);
  }
  render() { return this.state.failed ? null : this.props.children; }
}
