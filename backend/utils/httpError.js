// An error whose message is safe to show to the user. Anything else becomes a generic 500 (see index.js).
function httpError(status, message, code) {
  return Object.assign(new Error(message), { status, code, expose: true });
}

module.exports = { httpError };
