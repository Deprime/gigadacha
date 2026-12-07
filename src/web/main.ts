import { mount } from "svelte";
import App from "./App.svelte";
import "./game.css";

mount(App, { target: document.getElementById("app")! });
