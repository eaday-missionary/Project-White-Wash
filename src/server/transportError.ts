export class TransportError extends Error {
  constructor(
    public status: number,
    message: string,
    public allowStale = false
  ) {
    super(message)
  }
}
