// Time is injected so that leases and waits can be tested without sleeping.

export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
  // Calls fn every ms until the returned function is called.
  every(ms: number, fn: () => Promise<void>): () => void;
}
