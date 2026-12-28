// Sub Maxxer's Settings part: the order, which entry the next request goes to and how full each quota is, then the
// connected providers that are not in the order. Read only: the order is changed by telling a conversation.
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	RowHeading,
	RowList,
	RowNote,
	type ThingSettingsProps,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { AUTO_MODEL, type AutoKind } from "./contract.ts";
import { busyLimits, nextUp, poolOf, type Rung } from "./ladder.ts";
import { messages } from "./messages.ts";
import styles from "./model-line.module.css";

export const SETTINGS_READ = ["setup"] as const;

/** The Pi this page is of: every page's address starts `/w/<pi>/`. */
const piId = () => /\/w\/([^/]+)/.exec(window.location.pathname)?.[1] as WorkspaceId | undefined;

const numbered = (at: number) =>
	function Place() {
		return <span className={styles.place}>{at}</span>;
	};

export function Settings({ held }: ThingSettingsProps<typeof AutoKind, typeof SETTINGS_READ>) {
	const { t } = useMessages(messages);
	const offered = useSessionModels(piId(), "new");
	const providers = offered.kind === "ready" ? offered.rows : [];
	const { ladder, limits, usage } = held.data.setup;
	const now = Date.now();
	const byPool = Object.fromEntries(limits.map((limit) => [limit.pool, limit]));
	const busy = busyLimits(ladder, byPool, usage, now);
	const next = nextUp(ladder, byPool, usage, now);
	const when = (at: number) =>
		new Date(at).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" });
	const providerOf = (rung: Rung) => providers.find((each) => each.provider === rung.provider)?.name;
	const nameOf = (rung: Rung) => rung.name ?? rung.model;
	const about = (rung: Rung) => {
		const windows = (usage.find((each) => each.pool === poolOf(rung))?.windows ?? [])
			.filter((each) => each.resetsAt > now)
			.map((each) =>
				t(
					"percent",
					each.window === "5h" ? t("fiveHour") : each.window === "7d" ? t("week") : each.window,
					Math.min(each.used, 100),
				),
			);
		const until = busy[poolOf(rung)]?.until ?? 0;
		return [
			providerOf(rung),
			...(until > now ? [t("usedUp", when(until))] : windows.length === 0 ? [t("noUsage")] : windows),
		]
			.filter(Boolean)
			.join(" · ");
	};
	const others = providers.filter(
		(each) =>
			!each.models.some((model) => model.model === AUTO_MODEL.id) &&
			!ladder.some((rung) => rung.provider === each.provider),
	);
	return (
		<div data-maxxer-settings="">
			<RowHeading>{t("order")}</RowHeading>
			<RowNote>{ladder.length === 0 ? t("empty") : t("orderHelp")}</RowNote>
			<RowList>
				{ladder.map((rung, at) => (
					<ValueRow
						key={`${rung.provider}/${rung.model}`}
						data={{ "data-maxxer-rung": rung === next ? "next" : "" }}
						Icon={numbered(at + 1)}
						label={nameOf(rung)}
						description={about(rung)}
						control={rung === next ? <strong className={styles.next}>{t("next")}</strong> : undefined}
					/>
				))}
			</RowList>
			{others.length === 0 ? null : (
				<>
					<RowHeading>{t("others")}</RowHeading>
					<RowList>
						{others.map((each) => (
							<ValueRow
								key={each.provider}
								Icon={Blank}
								label={each.name}
								description={t("models", each.models.length)}
							/>
						))}
					</RowList>
				</>
			)}
			<RowNote>{t("change")}</RowNote>
			<RowNote>
				{t(
					"example",
					(ladder.length > 0 ? ladder.map(nameOf) : ["Claude Sonnet", "GPT", "DeepSeek"]).join(t("joiner")),
				)}
			</RowNote>
		</div>
	);
}

function Blank() {
	return <span className={styles.place}>–</span>;
}
