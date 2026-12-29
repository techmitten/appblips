// An error whose message is written for the user. `code` 'password': the PDF
// needs a (different) password.
export class PdfError extends Error {
  constructor(message, code = '') {
    super(message);
    this.name = 'PdfError';
    this.code = code;
  }
}
