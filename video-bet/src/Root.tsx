import React from "react";
import { Composition } from "remotion";
import { PisaShort, PISA_FRAMES } from "./videos/pisa/Pisa";
import { BetShort, BET_FRAMES } from "./videos/bet/Bet";
export const Root: React.FC = () => (
  <>
    <Composition id="PisaShort" component={PisaShort} durationInFrames={PISA_FRAMES} fps={30} width={1080} height={1920} />
    <Composition id="BetShort" component={BetShort} durationInFrames={BET_FRAMES} fps={30} width={1080} height={1920} />
  </>
);
