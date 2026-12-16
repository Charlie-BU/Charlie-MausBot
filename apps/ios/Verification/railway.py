"""Create a private Xcode Run scheme using only the Railway origin from the repo .env."""
import getpass
import re
import xml.etree.ElementTree as ET
from pathlib import Path


def configure(ios):
    values = (ios.parents[1] / ".env").read_text().splitlines()
    origin = next((s.partition("=")[2].strip().strip("\"'").rstrip("/")
                   for s in values if s.partition("=")[0].strip() == "OMB_RAILWAY_ORIGIN"), "")
    if not re.fullmatch(r"https://[a-z0-9][a-z0-9.-]*[a-z0-9]", origin):
        raise SystemExit("Set OMB_RAILWAY_ORIGIN to the Railway HTTPS origin in the repo .env")
    project = ios / "MausBot.xcodeproj"
    scheme = ET.parse(project / "xcshareddata/xcschemes/MausBot.xcscheme")
    launch = scheme.find("LaunchAction")
    if launch.get("buildConfiguration") != "Debug":
        raise SystemExit("Expected a Debug Run action")
    variables = launch.find("EnvironmentVariables")
    if variables is None:
        variables = ET.SubElement(launch, "EnvironmentVariables")
    ET.SubElement(variables, "EnvironmentVariable", key="MAUSBOT_XCODE_RAILWAY",
                  value=origin, isEnabled="YES")
    output = project / "xcuserdata" / (getpass.getuser() + ".xcuserdatad") / "xcschemes"
    output.mkdir(parents=True, exist_ok=True)
    scheme.write(output / "MausBot Railway.xcscheme", encoding="UTF-8", xml_declaration=True)
    print("Ready: MausBot Railway · " + origin)


if __name__ == "__main__":
    configure(Path(__file__).resolve().parents[1])
