// The page's part: the line saying which model answers, and why, where it changed.
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { type EntryRendererProps, entryRenderer } from "@earendil-works/pi-roam/v1/web/transcript";
import { ModelEntry, type Said } from "./contract.ts";
import { lineOf } from "./line.ts";
import styles from "./model-line.module.css";

function ModelLine({ entry }: EntryRendererProps<Said>) {
	return (
		<p className={styles.line} data-maxxer-line="">
			{lineOf(entry.data, Date.now())}
		</p>
	);
}

export default defineFacet((_host, self) => {
	entryRenderer(self, ModelEntry, ModelLine);
});
