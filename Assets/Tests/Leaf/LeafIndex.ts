import {scenariosIndex} from "Leaf.lspkg/Scenarios/decorator/ScenarioIndexDecorator"
import {ScenarioMetadata} from "Leaf.lspkg/Scenarios/scenario/ScenarioMetadata"
import {LeftmarkC5PlacingScenario} from "./LeftmarkC5PlacingScenario"
import {LeftmarkC1AllWellScenario} from "./LeftmarkC1AllWellScenario"
import {LeftmarkC2CueScenario} from "./LeftmarkC2CueScenario"
import {LeftmarkC3ClearScenario} from "./LeftmarkC3ClearScenario"
import {LeftmarkC4SilentScenario} from "./LeftmarkC4SilentScenario"
import {LeftmarkC6FadingScenario} from "./LeftmarkC6FadingScenario"
import {LeftmarkC7WaitScenario} from "./LeftmarkC7WaitScenario"
import {LeftmarkC8RemoveScenario} from "./LeftmarkC8RemoveScenario"
import {LeftmarkC10DeviceStartScenario} from "./LeftmarkC10DeviceStartScenario"
import {LeftmarkC11StayRingScenario} from "./LeftmarkC11StayRingScenario"

@component
export class LeafIndex extends BaseScriptComponent {
  @scenariosIndex
  static scenariosIndex: ScenarioMetadata[] = [
    {id: "c5-placing", typename: LeftmarkC5PlacingScenario.getTypeName()},
    {id: "c1-all-well", typename: LeftmarkC1AllWellScenario.getTypeName()},
    {id: "c2-cue", typename: LeftmarkC2CueScenario.getTypeName()},
    {id: "c3-clear", typename: LeftmarkC3ClearScenario.getTypeName()},
    {id: "c4-silent", typename: LeftmarkC4SilentScenario.getTypeName()},
    {id: "c6-fading", typename: LeftmarkC6FadingScenario.getTypeName()},
    {id: "c7-wait", typename: LeftmarkC7WaitScenario.getTypeName()},
    {id: "c8-remove", typename: LeftmarkC8RemoveScenario.getTypeName()},
    {id: "c10-device-start", typename: LeftmarkC10DeviceStartScenario.getTypeName()},
    {id: "c11-stay-ring", typename: LeftmarkC11StayRingScenario.getTypeName()},
  ]
}
