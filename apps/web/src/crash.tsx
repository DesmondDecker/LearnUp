import { Component, ReactNode } from "react";

export class Crash extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <div role="alert" className="card space-y-3">
        <h1>This screen didn’t load</h1>
        <p>Your saved information is safe.</p>
        <button className="btn" onClick={() => location.assign("/")}>
          Go to the start
        </button>
      </div>
    ) : (
      this.props.children
    );
  }
}
