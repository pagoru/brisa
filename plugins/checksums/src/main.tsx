import { bytes, plugin } from "@brisa/api";

type Sum = { size: number; sum: string };

export default plugin((brisa) => {
  brisa.menus.add("project", (path) => [{
    label: "Copy SHA-256",
    run: async () => {
      const { size, sum } = await brisa.call<Sum>("sum", path);
      await brisa.clipboard.write(sum);
      brisa.dialogs.toast(`Copied the SHA-256 of ${bytes(size)}`);
    },
  }]);
});
