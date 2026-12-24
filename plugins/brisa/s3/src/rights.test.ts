import { allows, describe, grantsOf, isAdmin, policyOf, rightsIn, wordsOf, wrongPolicy } from "./rights.ts";

const same = (a: unknown, b: unknown) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} != ${JSON.stringify(b)}`);
};
const make = (...Statement: unknown[]) => JSON.stringify({ Version: "2012-10-17", Statement });

Deno.test("a table becomes a policy and back", () => {
  const grants = [{ bucket: "uploads", folder: "invoices/", read: true, write: true, remove: false }, { bucket: "*", folder: "", read: true, write: false, remove: false }];
  same(grantsOf(policyOf(grants)), grants);
  same(grantsOf(policyOf([{ bucket: "in", folder: "", read: false, write: true, remove: false }])), [{ bucket: "in", folder: "", read: false, write: true, remove: false }]);
});

Deno.test("a policy that says more than a table is left as it is", () => {
  same(grantsOf(make({ Effect: "Allow", Action: ["s3:*"], Resource: ["arn:aws:s3:::*"] })), undefined);
  same(grantsOf(make({ Effect: "Deny", Action: ["s3:GetObject"], Resource: ["arn:aws:s3:::a/*"] })), undefined);
  same(grantsOf("{"), undefined);
});

Deno.test("deny wins, and what nobody allows is denied", () => {
  const all = make({ Effect: "Allow", Action: ["s3:*"], Resource: ["arn:aws:s3:::*"] });
  const no = make({ Effect: "Deny", Action: "s3:DeleteObject", Resource: "arn:aws:s3:::backups/*" });
  same(allows([all], "s3:DeleteObject", "backups/a"), true);
  same(allows([all, no], "s3:DeleteObject", "backups/a"), false);
  same(allows([], "s3:GetObject", "backups/a"), false);
  same(rightsIn([policyOf([{ bucket: "a.b", folder: "", read: true, write: false, remove: false }])], "a.b"), [{ bucket: "a.b", folder: "", read: true, write: false, remove: false }]);
  same(rightsIn([policyOf([{ bucket: "a.b", folder: "", read: true, write: false, remove: false }])], "axb"), []);
});

Deno.test("mistakes are told before the server does", () => {
  same(wrongPolicy(policyOf([{ bucket: "a", folder: "", read: true, write: false, remove: false }])), "");
  same(wrongPolicy(make({ Effect: "Allow", Action: ["admin:*"] })), "");
  same(wrongPolicy(make({ Effect: "allow", Action: "s3:*", Resource: "*" })), "Statement 1: Effect is Allow or Deny.");
  same(isAdmin([make({ Effect: "Allow", Action: ["admin:*"] })]), true);
});

Deno.test("only a folder", () => {
  const p = policyOf([{ bucket: "a", folder: "in/", read: true, write: false, remove: false }]);
  same(allows([p], "s3:GetObject", "a/in/x"), true);
  same(allows([p], "s3:GetObject", "a/out/x"), false);
  same(rightsIn([p], "a").map((g) => g.folder), ["in/"]);
});

Deno.test("told in plain words", () => {
  same(wordsOf([{ bucket: "a", folder: "", read: true, write: true, remove: false }, { bucket: "b", folder: "in/", read: true, write: true, remove: false }]), "Can see and upload files, but not delete them, in a and b/in/.");
  same(wordsOf([{ bucket: "*", folder: "", read: true, write: true, remove: true }]), "Can see, upload and delete files in every bucket. New buckets count too.");
  same(wordsOf([{ bucket: "a", folder: "", read: false, write: true, remove: false }]), "Can upload files, but not see them, in a.");
  same(describe(make({ Effect: "Allow", Action: ["admin:*"] })), "Can do everything: files, buckets, users and the server itself.");
});

Deno.test("read in the order that a server writes", () => {
  const text = JSON.stringify({ ID: "", Statement: [{ Resource: ["arn:aws:s3:::a"], Action: ["s3:ListBucket", "s3:GetBucketLocation"], Effect: "Allow" }, { Action: ["s3:GetObject"], Effect: "Allow", Resource: ["arn:aws:s3:::a/*"] }], Version: "2012-10-17" });
  same(grantsOf(text), [{ bucket: "a", folder: "", read: true, write: false, remove: false }]);
});

Deno.test("a key never does more than its user", () => {
  const all = make({ Effect: "Allow", Action: ["s3:*"], Resource: ["arn:aws:s3:::*"] }), look = policyOf([{ bucket: "a", folder: "", read: true, write: false, remove: false }]);
  same(rightsIn([all], "a", [look]), [{ bucket: "a", folder: "", read: true, write: false, remove: false }]);
  same(rightsIn([all], "b", [look]), []);
});
