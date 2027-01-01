"""python3 -I check.py <window.xml> [on:<text>] [off:<text>] [none:<part of a text>] ...

on/off: the thing with exactly this text is there, and it is switched on, or off. none: no text on the screen holds this part.
"""
import sys
import xml.etree.ElementTree as ET

root = ET.parse(sys.argv[1]).getroot()
parents = {child: node for node in root.iter() for child in node}


def label(node: ET.Element) -> str:
    return node.get("text") or node.get("content-desc") or ""


def enabled(node: ET.Element) -> bool:
    while node is not None and node.tag == "node":
        if node.get("enabled") == "false":
            return False
        node = parents.get(node)
    return True


failed = False
for wish in sys.argv[2:]:
    kind, text = wish.split(":", 1)
    if kind == "none":
        good = not any(text in label(node) for node in root.iter("node"))
    else:
        found = [node for node in root.iter("node") if label(node) == text]
        good = bool(found) and all(enabled(node) == (kind == "on") for node in found)
    print("PASS" if good else "FAIL", wish)
    failed |= not good
sys.exit(failed)
