// The page's part: the line saying which model answers, and why, where it changed.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { NeurologyIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { type EntryRendererProps, entryRenderer } from "@earendil-works/pi-roam/v1/web/transcript";
import { MaxxerKind, ModelEntry, type Said } from "./contract.ts";
import { lineOf } from "./line.ts";
import { messages } from "./messages.ts";
import styles from "./model-line.module.css";
import { SETTINGS_READ, Settings } from "./settings.tsx";

function ModelLine({ entry }: EntryRendererProps<Said>) {
	return (
		<p className={styles.line} data-maxxer-line="">
			{lineOf(entry.data, Date.now())}
		</p>
	);
}

export default defineFacet((_host, self) => {
	entryRenderer(self, ModelEntry, ModelLine);
	thingPage(self, MaxxerKind, {
		title: messages.message("title"),
		icon: NeurologyIcon,
		views: [],
		configuration: true,
		settings: { component: Settings, read: SETTINGS_READ },
	});
	self.contribute(Translations, messages.translations);
});
