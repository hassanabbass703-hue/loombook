export class AppError extends Error {
  constructor(status, code, message, fields) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

export const invalid = (fields) => new AppError(422, 'validation_failed', 'Some fields are not valid.', fields);
export const unauthenticated = () => new AppError(401, 'unauthenticated', 'Sign in required.');
export const forbidden = (code = 'forbidden', message = 'You do not have permission for this action.') => new AppError(403, code, message);
export const notFound = () => new AppError(404, 'not_found', 'Not found.');
export const conflict = (code, message) => new AppError(409, code, message);
