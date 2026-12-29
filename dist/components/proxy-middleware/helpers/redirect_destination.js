"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.is_destination_set_by_author = void 0;
const requestly_core_1 = require("@requestly/requestly-core");
const parse_url = (url) => {
    try {
        return new URL(url);
    }
    catch (e) {
        return null;
    }
};
// What the author typed, without the parts filled in from the request URL: "$1" in every rule
// type, plus the other String.replace patterns ("$&", "$<name>", ...) that Replace supports.
const parse_typed_url = (text) => parse_url(String(text !== null && text !== void 0 ? text : "").replace(/\$(\d+|[$&`']|<[^>]*>)/g, ""));
const is_same_scheme_and_host = (a, b) => !!a && !!b && a.protocol === b.protocol && a.host === b.host;
/**
 * Did the rule author choose the scheme and host of this redirect destination?
 *
 * requestly-core copies text from the request URL into the destination, so a page that matches
 * the rule can change it. The proxy may only fetch a destination itself when the page could
 * not have picked the host (RQ-2435).
 */
const is_destination_set_by_author = (rule, request_url, destination_url) => {
    var _a;
    const destination = parse_url(destination_url);
    if (!destination)
        return false;
    const pairs = (rule === null || rule === void 0 ? void 0 : rule.pairs) || [];
    switch (rule === null || rule === void 0 ? void 0 : rule.ruleType) {
        case requestly_core_1.CONSTANTS.RULE_TYPES.REDIRECT:
            return pairs.some((pair) => is_same_scheme_and_host(parse_typed_url(pair.destination), destination));
        case requestly_core_1.CONSTANTS.RULE_TYPES.REPLACE:
            // A Replace rule can also change only the scheme ("https:" to "http:"). The host is then
            // the one the client already asked this proxy for.
            return (((_a = parse_url(request_url)) === null || _a === void 0 ? void 0 : _a.host) === destination.host ||
                pairs.some((pair) => is_same_scheme_and_host(parse_typed_url(pair.to), destination)));
        default:
            return false;
    }
};
exports.is_destination_set_by_author = is_destination_set_by_author;
