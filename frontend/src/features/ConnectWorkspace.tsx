import { useEffect, useRef, useState, type FormEvent } from "react";
import { Modal } from "../components/System";
import { Button } from "../vendor/Button";

const fileHint =
  "Choose the small state/token file or paste the service token.";
const fileLimit = 1000; // Preserve the established exclusive upper bound; do not read a large file.
interface Props {
  notice: string;
  connect: (value: string) => Promise<void>;
}

/** Local selection, validation and explicit connection have distinct states. Never upload the file. */
export function ConnectWorkspace({ notice, connect }: Props) {
  const [entry, setEntry] = useState(""),
    [feedback, setFeedback] = useState(""),
    [localError, setLocalError] = useState("");
  const [connecting, setConnecting] = useState(false),
    [reading, setReading] = useState(false);
  const generation = useRef(0),
    inFlight = useRef(false),
    fileInput = useRef<HTMLInputElement>(null);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  function paste(value: string) {
    generation.current++;
    if (fileInput.current) fileInput.current.value = "";
    setEntry(value);
    setReading(false);
    setFeedback("");
    setLocalError("");
  }
  async function fromFile(file?: File) {
    const mark = ++generation.current;
    setEntry("");
    setReading(false);
    setFeedback("");
    setLocalError("");
    if (!file) return;
    if (file.size === 0 || file.size >= fileLimit) {
      setFeedback(
        (file.size === 0
          ? "This file is empty. "
          : "This file is too large. ") + fileHint,
      );
      return;
    }
    setReading(true);
    try {
      const value = (await file.text()).trim();
      if (mark !== generation.current) return;
      if (!value) {
        setFeedback("This file contains no token. " + fileHint);
        return;
      }
      setEntry(value);
      setFeedback("Token file ready. Select Connect workspace to continue.");
    } catch {
      if (mark === generation.current)
        setFeedback("Could not read this file. " + fileHint);
    } finally {
      if (mark === generation.current) setReading(false);
    }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!entry.trim() || reading || inFlight.current) return;
    inFlight.current = true;
    setConnecting(true);
    setLocalError("");
    try {
      await connect(entry.trim());
    } catch (error) {
      setLocalError(
        error instanceof Error
          ? error.message
          : "Could not connect to this workspace. Try again.",
      );
    } finally {
      inFlight.current = false;
      setConnecting(false);
    }
  }
  return (
    <Modal title="Connect to Syntropic" error={localError || notice}>
      <form className="connect-form" aria-busy={connecting} onSubmit={submit}>
        <p className="subtle">
          Paste the token printed when you start Syntropic, or choose its local{" "}
          <code>state/token</code> file.
        </p>
        <label>
          Service token{" "}
          <input
            type="password"
            autoFocus
            autoComplete="off"
            value={entry}
            disabled={connecting}
            onChange={(e) => paste(e.currentTarget.value)}
          />
        </label>
        <label>
          Choose local token file{" "}
          <input
            type="file"
            ref={fileInput}
            disabled={connecting}
            aria-describedby={
              reading || feedback ? "token-file-feedback" : undefined
            }
            onChange={(e) => void fromFile(e.currentTarget.files?.[0])}
          />
        </label>
        {(reading || feedback) && (
          <p
            id="token-file-feedback"
            className="connect-feedback"
            role="status"
          >
            {reading ? "Reading the local token file…" : feedback}
          </p>
        )}
        <Button
          type="submit"
          variant="primary"
          disabled={!entry.trim() || connecting || reading}
        >
          {connecting ? "Connecting…" : "Connect workspace"}
        </Button>
      </form>
    </Modal>
  );
}
