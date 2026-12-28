// The stand-in providers on a session's worker: requests go to the test's service.
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { openAICompletionsApi, type Provider } from "@earendil-works/pi-roam/v1/worker";
import { thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { ModelProviderCode } from "@earendil-works/pi-roam/v1/worker/providers";
import { VENDORS } from "./contract.ts";

export default defineFacet((_host, self) => {
	const code = VENDORS.map(({ short, name, kind }) => {
		thingHarness(self, kind);
		const provider: Provider = {
			id: short,
			name,
			auth: { apiKey: { name: "none", resolve: async () => ({ auth: {} }) } },
			getModels: () => [],
			stream: openAICompletionsApi().streamSimple as Provider["stream"],
			streamSimple: openAICompletionsApi().streamSimple,
		};
		return { kind: kind.name, load: async () => provider };
	});
	self.contribute(ModelProviderCode, code);
});
