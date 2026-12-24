import { plugin } from "@brisa/api";
import { S3Card } from "./S3Card";
import { offerTo } from "./offer";

export default plugin((brisa) => {
  brisa.panels.add({ id: "s3", title: "S3 Buckets", icon: "bucket", render: ({ card }) => <S3Card {...card} /> });
  brisa.plugins.offer(offerTo(brisa.project.folder));
});
