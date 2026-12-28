// Sub Maxxer's Settings part: the order of Everyday and of Deep, which entry the next request goes to and how full each quota is, then the
// connected providers that are not in either. A model is swapped here; the order itself is changed by telling a
// conversation.
import { Button, IconButton } from "@earendil-works/elanor-react";
import type { Static, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import {
	Menu,
	MoreHorizIcon,
	RowHeading,
	RowList,
	RowNote,
	type ThingSettingsProps,
	useAction,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { ModelPicker, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useState } from "react";
import { type Choice, EVERYDAY_MODEL, type MaxxerKind, type QuotaWindowSchema } from "./contract.ts";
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

export function Settings({ held, readOnly }: ThingSettingsProps<typeof MaxxerKind, typeof SETTINGS_READ>) {
	const { t } = useMessages(messages);
	const offered = useSessionModels(piId(), "new");
	const providers = offered.kind === "ready" ? offered.rows : [];
	const { ladder: everyday, deep, limits, usage } = held.data.setup;
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	const quota = readOnly ? undefined : held.can.quota;
	const quotaAction = useAction(held);
	const [reading, setReading] = useState<{ windows: Static<typeof QuotaWindowSchema>[]; at: number }>();
	const now = Date.now();
	const byPool = Object.fromEntries(limits.map((limit) => [limit.pool, limit]));
	const when = (at: number) =>
		new Date(at).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" });
	const nameOf = (rung: Rung) => rung.name ?? rung.model;
	const about = (rung: Rung, busy: ReturnType<typeof busyLimits>) => {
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
		return [...(until > now ? [t("usedUp", when(until))] : windows.length === 0 ? [t("noUsage")] : windows)]
			.filter(Boolean)
			.join(" · ");
	};
	const swappable = providers
		.filter((each) => !each.models.some((model) => model.model === EVERYDAY_MODEL.id))
		.map((each) => ({ ...each, models: each.models.map((model) => ({ ...model, reasoning: false })) }));
	const others = providers.filter(
		(each) =>
			!each.models.some((model) => model.model === EVERYDAY_MODEL.id) &&
			![...everyday, ...deep].some((rung) => rung.provider === each.provider),
	);
	const order = (choice: Choice, ladder: readonly Rung[]) => {
		const busy = busyLimits(ladder, byPool, usage, now);
		const next = nextUp(ladder, byPool, usage, now);
		return (
			<>
				<RowHeading>{t(choice)}</RowHeading>
				{ladder.length === 0 ? <RowNote>{t("empty")}</RowNote> : null}
				<RowList data={{ "data-maxxer-choice": choice }}>
					{ladder.map((rung, at) => (
						<ValueRow
							// biome-ignore lint/suspicious/noArrayIndexKey: a row is a place in the order
							key={at}
							data={{ "data-maxxer-rung": rung === next ? "next" : "" }}
							Icon={numbered(at + 1)}
							label={
								<span className={styles.model}>
									<ModelPicker
										models={offered.kind === "ready" ? swappable : undefined}
										value={{ provider: rung.provider, model: rung.model, thinking: "off" } as ModelChoice}
										variant="ghost"
										{...(edit === undefined
											? {}
											: {
													onChange: (picked: ModelChoice) => {
														const name =
															providers
																.find((each) => each.provider === picked.provider)
																?.models.find((each) => each.model === picked.model)?.name ??
															picked.model;
														void action.run((ctx) =>
															edit.setSlot(
																{ choice, at, provider: picked.provider, model: picked.model, name },
																ctx,
															),
														);
													},
												})}
									/>
								</span>
							}
							description={
								<>
									{rung === next ? <strong className={styles.next}>{t("next")} · </strong> : null}
									{about(rung, busy)}
								</>
							}
							control={
								edit === undefined || ladder.length < 2 ? undefined : (
									<Menu.Root>
										<Menu.Trigger
											render={
												<IconButton
													aria-label={t("actions", nameOf(rung))}
													data-maxxer-move={at}
													density="default"
													hierarchy="tertiary"
												/>
											}
										>
											<MoreHorizIcon />
										</Menu.Trigger>
										<Menu.Portal>
											<Menu.Positioner align="end" sideOffset={4}>
												<Menu.Popup>
													<Menu.Item
														disabled={at === 0}
														onClick={() =>
															void action.run((ctx) => edit.move({ choice, from: at, to: at - 1 }, ctx))
														}
													>
														{t("up")}
													</Menu.Item>
													<Menu.Item
														disabled={at === ladder.length - 1}
														onClick={() =>
															void action.run((ctx) => edit.move({ choice, from: at, to: at + 1 }, ctx))
														}
													>
														{t("down")}
													</Menu.Item>
												</Menu.Popup>
											</Menu.Positioner>
										</Menu.Portal>
									</Menu.Root>
								)
							}
						/>
					))}
				</RowList>
			</>
		);
	};
	return (
		<div data-maxxer-settings="">
			<RowNote>{t("orderHelp")}</RowNote>
			{order("everyday", everyday)}
			{order("deep", deep)}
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
			{quota === undefined ? null : (
				<>
					<RowHeading>{t("quotaHeading")}</RowHeading>
					<RowList>
						<ValueRow
							label={reading ? t("quotaChecked", when(reading.at)) : t("quotaManual")}
							description={quotaAction.error ?? t("quotaHelp")}
							control={
								<Button
									aria-label={t("quotaCheck")}
									disabled={quotaAction.pending}
									onClick={() =>
										void quotaAction.run(async (ctx) => {
											setReading(undefined);
											const windows = await quota.checkQuota({}, ctx);
											setReading({ windows, at: Date.now() });
										})
									}
								>
									{t("quotaButton")}
								</Button>
							}
						/>
						{reading?.windows.map((window, index) => (
							<ValueRow
								// biome-ignore lint/suspicious/noArrayIndexKey: one reading replaces this snapshot
								key={index}
								label={
									window.minutes === 300
										? t("fiveHour")
										: window.minutes === 10080
											? t("week")
											: t("quotaMinutes", window.minutes)
								}
								description={t("quotaWindow", window.used, when(window.reset))}
							/>
						))}
					</RowList>
				</>
			)}
			<RowNote>{t("change")}</RowNote>
			<RowNote>
				{t(
					"example",
					(everyday.length > 0 ? everyday.map(nameOf) : ["Claude Sonnet", "GPT", "DeepSeek"]).join(t("joiner")),
				)}
			</RowNote>
		</div>
	);
}

function Blank() {
	return <span className={styles.place}>–</span>;
}
