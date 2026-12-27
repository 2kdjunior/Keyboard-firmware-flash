// The one web address "Tell us how it went" may open: a new issue of Soul
// HE's own repository (app/feedback.mjs builds it)
const START = "https://github.com/2kdjunior/Keyboard-firmware-flash/issues/new?";
const isIssueUrl = (u) => typeof u === "string" && u.length <= 8000 && u.startsWith(START) && !/[\s"<>\\^`{|}]/.test(u);
module.exports = { isIssueUrl };
