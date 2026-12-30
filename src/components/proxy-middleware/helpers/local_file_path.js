import path from "path";
import { CONSTANTS as GLOBAL_CONSTANTS } from "@requestly/requestly-core";

const FILE_SCHEME = "file://";
// "$1" and the like: where text from the request URL goes.
const PLACEHOLDER = /\$(\d+|[$&`']|<[^>]*>)/;

const strip_file_scheme = (url) =>
  typeof url === "string" && url.startsWith(FILE_SCHEME)
    ? url.slice(FILE_SCHEME.length)
    : null;

// The folder the author typed before the first placeholder, or null if there is none.
const get_typed_folder = (typed_path) => {
  const before_placeholder = typed_path.split(PLACEHOLDER)[0];
  const folder = before_placeholder.slice(
    0,
    Math.max(
      before_placeholder.lastIndexOf("/"),
      before_placeholder.lastIndexOf(path.sep)
    ) + 1
  );
  return folder || null;
};

// The resolved path if it is inside `folder`, else null. The caller must read this resolved
// path: with a symlink in the way, the original text could lead somewhere else.
const resolve_inside = (folder, file_path) => {
  if (!folder) return null;
  const root = path.resolve(folder);
  // "file:///$1" names no folder: it would allow every file on the disk.
  if (root === path.parse(root).root) return null;

  const resolved = path.resolve(file_path);
  const relative = path.relative(root, resolved);
  const is_inside =
    relative !== "" &&
    relative !== ".." &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative);
  return is_inside ? resolved : null;
};

const resolve_typed_path = (typed_path, file_path) => {
  if (typeof typed_path !== "string") return null;
  // Check for a placeholder first: the page can send the text "$1", which leaves the path unchanged.
  if (PLACEHOLDER.test(typed_path)) {
    return resolve_inside(get_typed_folder(typed_path), file_path);
  }
  return typed_path === file_path ? file_path : null;
};

/**
 * The local file a rule action may read, or null.
 *
 * requestly-core copies text from the request URL into the path, so a page that matches the
 * rule can change it. A path the author typed in full is read as it is. Otherwise the file has
 * to be inside the folder the author typed (RQ-2469).
 */
export const get_readable_file_path = (rule, rule_action) => {
  const pairs = rule?.pairs || [];
  const first_match = (resolve) =>
    pairs.map(resolve).find((file_path) => file_path !== null) ?? null;

  switch (rule?.ruleType) {
    case GLOBAL_CONSTANTS.RULE_TYPES.RESPONSE:
      return typeof rule_action?.response === "string"
        ? resolve_typed_path(pairs[0]?.response?.value, rule_action.response)
        : null;

    case GLOBAL_CONSTANTS.RULE_TYPES.REDIRECT: {
      const file_path = strip_file_scheme(rule_action?.url);
      if (file_path === null) return null;
      return first_match((pair) =>
        resolve_typed_path(strip_file_scheme(pair.destination), file_path)
      );
    }

    case GLOBAL_CONSTANTS.RULE_TYPES.REPLACE: {
      const file_path = strip_file_scheme(rule_action?.url);
      if (file_path === null) return null;
      // The rest of the request URL follows "to", so "to" is the folder.
      return first_match((pair) => {
        const typed_path = strip_file_scheme(pair.to);
        if (typed_path === null) return null;
        return (
          resolve_typed_path(typed_path, file_path) ??
          (PLACEHOLDER.test(typed_path)
            ? null
            : resolve_inside(typed_path, file_path))
        );
      });
    }

    default:
      return null;
  }
};
