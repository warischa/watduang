// The one switch for every ad slot on the site (ADR-0081, owner pick 2026-12-22): off until AdSense
// serves, so no visitor sees an empty reserved box. Turn it on in the commit that adds the ad code
// (gh#29); each page then renders its reserved slot again, at the height it always had.
export const ADS_LIVE: boolean = false;
