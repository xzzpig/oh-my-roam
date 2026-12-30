import { MakeProvider, ProviderSettings } from "./provider-settings.tsx";
import {
  CheckRow,
  PublicIcon,
  SearchIcon,
  thingPage,
} from "@earendil-works/pi-roam/v1/web";
import { cards } from "./cards.tsx";
import { Settings } from "./settings.tsx";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { kind, names, messages, service } from "./contract.ts";
export default defineFacet((_host, self) => {
  self.contribute(Translations, messages.translations);
  cards(self);
  thingPage(self, service, {
    title: messages.message("serviceTitle"),
    icon: SearchIcon,
    configuration: true,
    views: [],
    make: { component: MakeProvider },
    settings: { component: ProviderSettings },
  });
  switchesPage(self, kind, {
    makeRow: CheckRow,
    more: (props) => (
      <Settings key={`${props.workspace}:${props.thing}`} {...props} />
    ),
    title: messages.message("title"),
    icon: PublicIcon,
    switches: names,
    note: messages.message("note"),
    hiddenLine: messages.message("hidden"),
    labels: {
      web_search: { label: messages.message("web_search") },
      fetch_content: { label: messages.message("fetch_content") },
      get_search_content: { label: messages.message("get_search_content") },
      source_check: { label: messages.message("source_check") },
    },
  });
});
