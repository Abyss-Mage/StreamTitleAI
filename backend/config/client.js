// The address users open the app at. new URL() drops ":80", which browsers also leave out of the Origin header.
const CLIENT_URL = new URL(process.env.CLIENT_URL || 'http://localhost').origin;

module.exports = { CLIENT_URL };
