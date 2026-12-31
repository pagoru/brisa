/** Made by app/plugin-api.mjs: the modules of Brisa that its panels import, for copies of them that somebody edits. */
import * as m0 from "../../../core/krv/model";
import * as m1 from "../../../core/kv/value";
import * as m2 from "../../Dropdown";
import * as m3 from "../../ErrorText";
import * as m4 from "../../GithubAccount";
import * as m5 from "../../NewProject";
import * as m6 from "../../RepoList";
import * as m7 from "../../StatusBar";
import * as m8 from "../../WorkflowMark";
import * as m9 from "../../ai/activity";
import * as m10 from "../../ai/ghost";
import * as m11 from "../../archive/ArchiveView";
import * as m12 from "../../archive/ZipCard";
import * as m13 from "../../archive/tree";
import * as m14 from "../../archive/zip";
import * as m15 from "../../backend";
import * as m16 from "../../background";
import * as m17 from "../../cards/EditorError";
import * as m18 from "../../cards/RunView";
import * as m19 from "../../cards/TaskAct";
import * as m20 from "../../cards/WorkflowHistory";
import * as m21 from "../../cards/terminalLook";
import * as m22 from "../../cards/terminalOutput";
import * as m23 from "../../chat/api";
import * as m24 from "../../chat/store";
import * as m25 from "../../copyPath";
import * as m26 from "../../database/Keep";
import * as m27 from "../../database/Parts";
import * as m28 from "../../database/api";
import * as m29 from "../../database/format";
import * as m30 from "../../database/kinds";
import * as m31 from "../../dialog";
import * as m32 from "../../editor/SymbolPopups";
import * as m33 from "../../editor/actions";
import * as m34 from "../../editor/buffers";
import * as m35 from "../../editor/fileCache";
import * as m36 from "../../editor/find";
import * as m37 from "../../editor/formatters";
import * as m38 from "../../editor/keymap";
import * as m39 from "../../editor/language";
import * as m40 from "../../editor/lineDiff";
import * as m41 from "../../editor/roles";
import * as m42 from "../../editor/setup";
import * as m43 from "../../editor/theme";
import * as m44 from "../../editor/typescript";
import * as m45 from "../../editor/viewer";
import * as m46 from "../../editor/yamlColors";
import * as m47 from "../../find/FolderFilter";
import * as m48 from "../../find/folder";
import * as m49 from "../../git/DiffView";
import * as m50 from "../../git/RebaseDialog";
import * as m51 from "../../git/Splitter";
import * as m52 from "../../git/api";
import * as m53 from "../../git/base";
import * as m54 from "../../git/branchActions";
import * as m55 from "../../git/changeTree";
import * as m56 from "../../git/githubRepo";
import * as m57 from "../../git/popups";
import * as m58 from "../../git/repo";
import * as m59 from "../../git/sync";
import * as m60 from "../../http/EnvironmentBar";
import * as m61 from "../../http/api";
import * as m62 from "../../http/body";
import * as m63 from "../../http/parse";
import * as m64 from "../../http/store";
import * as m65 from "../../http/variables";
import * as m66 from "../../icons";
import * as m67 from "../../images";
import * as m68 from "../../inlineCode";
import * as m69 from "../../invoke";
import * as m70 from "../../jobs";
import * as m71 from "../../keymap";
import * as m72 from "../../keys";
import * as m73 from "../../later";
import * as m74 from "../../lsp/session";
import * as m75 from "../../markdown/MarkdownPreview";
import * as m76 from "../../markdown/modes";
import * as m77 from "../../markdown/render";
import * as m78 from "../../move";
import * as m79 from "../../navigation";
import * as m80 from "../../php/container";
import * as m81 from "../../plugins/NewPlugin";
import * as m82 from "../../plugins/Offer";
import * as m83 from "../../plugins/format";
import * as m84 from "../../plugins/host/cards";
import * as m85 from "../../plugins/host/core";
import * as m86 from "../../plugins/host/editor";
import * as m87 from "../../plugins/host/errors";
import * as m88 from "../../plugins/host/hooks";
import * as m89 from "../../plugins/host/host";
import * as m90 from "../../plugins/host/kit";
import * as m91 from "../../plugins/host/log";
import * as m92 from "../../plugins/host/menus";
import * as m93 from "../../plugins/host/offering";
import * as m94 from "../../plugins/host/registry";
import * as m95 from "../../plugins/host/rows";
import * as m96 from "../../plugins/host/run";
import * as m97 from "../../plugins/host/state";
import * as m98 from "../../plugins/host/terminals";
import * as m99 from "../../plugins/host/window";
import * as m100 from "../../plugins/list";
import * as m101 from "../../plugins/market";
import * as m102 from "../../plugins/reference";
import * as m103 from "../../plugins/store";
import * as m104 from "../../plugins/work";
import * as m105 from "../../preview/cdp";
import * as m106 from "../../preview/changed";
import * as m107 from "../../preview/enabled";
import * as m108 from "../../preview/frame";
import * as m109 from "../../preview/frameLog";
import * as m110 from "../../preview/input";
import * as m111 from "../../preview/pageOf";
import * as m112 from "../../preview/pages";
import * as m113 from "../../preview/pointer";
import * as m114 from "../../preview/screens";
import * as m115 from "../../preview/servers";
import * as m116 from "../../preview/shots";
import * as m117 from "../../preview/stream";
import * as m118 from "../../problems/store";
import * as m119 from "../../project";
import * as m120 from "../../rename";
import * as m121 from "../../reveal";
import * as m122 from "../../runs";
import * as m123 from "../../settings/projectConfig";
import * as m124 from "../../settings/schema";
import * as m125 from "../../settings/storage";
import * as m126 from "../../settings/store";
import * as m127 from "../../sync/store";
import * as m128 from "../../tasks";
import * as m129 from "../../temp";
import * as m130 from "../../trust/GitOff";
import * as m131 from "../../trust/trust";
import * as m132 from "../../typing";
import * as m133 from "../../usage/UsageRail";
import * as m134 from "../../usage/data";
import * as m135 from "../../usage/store";
import * as m136 from "../../usage/waits";
import * as m137 from "../../vault";
import * as m138 from "../../workflowRun";
import * as m139 from "../../workflows";

export const parts: Record<string, unknown> = {
  "@brisa/core/krv/model": m0,
  "@brisa/core/kv/value": m1,
  "@brisa/parts/Dropdown": m2,
  "@brisa/parts/ErrorText": m3,
  "@brisa/parts/GithubAccount": m4,
  "@brisa/parts/NewProject": m5,
  "@brisa/parts/RepoList": m6,
  "@brisa/parts/StatusBar": m7,
  "@brisa/parts/WorkflowMark": m8,
  "@brisa/parts/ai/activity": m9,
  "@brisa/parts/ai/ghost": m10,
  "@brisa/parts/archive/ArchiveView": m11,
  "@brisa/parts/archive/ZipCard": m12,
  "@brisa/parts/archive/tree": m13,
  "@brisa/parts/archive/zip": m14,
  "@brisa/parts/backend": m15,
  "@brisa/parts/background": m16,
  "@brisa/parts/cards/EditorError": m17,
  "@brisa/parts/cards/RunView": m18,
  "@brisa/parts/cards/TaskAct": m19,
  "@brisa/parts/cards/WorkflowHistory": m20,
  "@brisa/parts/cards/terminalLook": m21,
  "@brisa/parts/cards/terminalOutput": m22,
  "@brisa/parts/chat/api": m23,
  "@brisa/parts/chat/store": m24,
  "@brisa/parts/copyPath": m25,
  "@brisa/parts/database/Keep": m26,
  "@brisa/parts/database/Parts": m27,
  "@brisa/parts/database/api": m28,
  "@brisa/parts/database/format": m29,
  "@brisa/parts/database/kinds": m30,
  "@brisa/parts/dialog": m31,
  "@brisa/parts/editor/SymbolPopups": m32,
  "@brisa/parts/editor/actions": m33,
  "@brisa/parts/editor/buffers": m34,
  "@brisa/parts/editor/fileCache": m35,
  "@brisa/parts/editor/find": m36,
  "@brisa/parts/editor/formatters": m37,
  "@brisa/parts/editor/keymap": m38,
  "@brisa/parts/editor/language": m39,
  "@brisa/parts/editor/lineDiff": m40,
  "@brisa/parts/editor/roles": m41,
  "@brisa/parts/editor/setup": m42,
  "@brisa/parts/editor/theme": m43,
  "@brisa/parts/editor/typescript": m44,
  "@brisa/parts/editor/viewer": m45,
  "@brisa/parts/editor/yamlColors": m46,
  "@brisa/parts/find/FolderFilter": m47,
  "@brisa/parts/find/folder": m48,
  "@brisa/parts/git/DiffView": m49,
  "@brisa/parts/git/RebaseDialog": m50,
  "@brisa/parts/git/Splitter": m51,
  "@brisa/parts/git/api": m52,
  "@brisa/parts/git/base": m53,
  "@brisa/parts/git/branchActions": m54,
  "@brisa/parts/git/changeTree": m55,
  "@brisa/parts/git/githubRepo": m56,
  "@brisa/parts/git/popups": m57,
  "@brisa/parts/git/repo": m58,
  "@brisa/parts/git/sync": m59,
  "@brisa/parts/http/EnvironmentBar": m60,
  "@brisa/parts/http/api": m61,
  "@brisa/parts/http/body": m62,
  "@brisa/parts/http/parse": m63,
  "@brisa/parts/http/store": m64,
  "@brisa/parts/http/variables": m65,
  "@brisa/parts/icons": m66,
  "@brisa/parts/images": m67,
  "@brisa/parts/inlineCode": m68,
  "@brisa/parts/invoke": m69,
  "@brisa/parts/jobs": m70,
  "@brisa/parts/keymap": m71,
  "@brisa/parts/keys": m72,
  "@brisa/parts/later": m73,
  "@brisa/parts/lsp/session": m74,
  "@brisa/parts/markdown/MarkdownPreview": m75,
  "@brisa/parts/markdown/modes": m76,
  "@brisa/parts/markdown/render": m77,
  "@brisa/parts/move": m78,
  "@brisa/parts/navigation": m79,
  "@brisa/parts/php/container": m80,
  "@brisa/parts/plugins/NewPlugin": m81,
  "@brisa/parts/plugins/Offer": m82,
  "@brisa/parts/plugins/format": m83,
  "@brisa/parts/plugins/host/cards": m84,
  "@brisa/parts/plugins/host/core": m85,
  "@brisa/parts/plugins/host/editor": m86,
  "@brisa/parts/plugins/host/errors": m87,
  "@brisa/parts/plugins/host/hooks": m88,
  "@brisa/parts/plugins/host/host": m89,
  "@brisa/parts/plugins/host/kit": m90,
  "@brisa/parts/plugins/host/log": m91,
  "@brisa/parts/plugins/host/menus": m92,
  "@brisa/parts/plugins/host/offering": m93,
  "@brisa/parts/plugins/host/registry": m94,
  "@brisa/parts/plugins/host/rows": m95,
  "@brisa/parts/plugins/host/run": m96,
  "@brisa/parts/plugins/host/state": m97,
  "@brisa/parts/plugins/host/terminals": m98,
  "@brisa/parts/plugins/host/window": m99,
  "@brisa/parts/plugins/list": m100,
  "@brisa/parts/plugins/market": m101,
  "@brisa/parts/plugins/reference": m102,
  "@brisa/parts/plugins/store": m103,
  "@brisa/parts/plugins/work": m104,
  "@brisa/parts/preview/cdp": m105,
  "@brisa/parts/preview/changed": m106,
  "@brisa/parts/preview/enabled": m107,
  "@brisa/parts/preview/frame": m108,
  "@brisa/parts/preview/frameLog": m109,
  "@brisa/parts/preview/input": m110,
  "@brisa/parts/preview/pageOf": m111,
  "@brisa/parts/preview/pages": m112,
  "@brisa/parts/preview/pointer": m113,
  "@brisa/parts/preview/screens": m114,
  "@brisa/parts/preview/servers": m115,
  "@brisa/parts/preview/shots": m116,
  "@brisa/parts/preview/stream": m117,
  "@brisa/parts/problems/store": m118,
  "@brisa/parts/project": m119,
  "@brisa/parts/rename": m120,
  "@brisa/parts/reveal": m121,
  "@brisa/parts/runs": m122,
  "@brisa/parts/settings/projectConfig": m123,
  "@brisa/parts/settings/schema": m124,
  "@brisa/parts/settings/storage": m125,
  "@brisa/parts/settings/store": m126,
  "@brisa/parts/sync/store": m127,
  "@brisa/parts/tasks": m128,
  "@brisa/parts/temp": m129,
  "@brisa/parts/trust/GitOff": m130,
  "@brisa/parts/trust/trust": m131,
  "@brisa/parts/typing": m132,
  "@brisa/parts/usage/UsageRail": m133,
  "@brisa/parts/usage/data": m134,
  "@brisa/parts/usage/store": m135,
  "@brisa/parts/usage/waits": m136,
  "@brisa/parts/vault": m137,
  "@brisa/parts/workflowRun": m138,
  "@brisa/parts/workflows": m139,
};
